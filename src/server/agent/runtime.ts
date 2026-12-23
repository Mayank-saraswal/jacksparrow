import "server-only";
import { z } from "zod";
import { registry } from "./policy";
import { Output, streamText, generateText, stepCountIs, tool } from "ai";
import { openai } from "@ai-sdk/openai";
import { db } from "@/server/db";
import { env } from "@/env";
import { goalInput, tomorrow, zone } from "@/lib/goal";
import {
  assertWithinLimit,
  incrementUsage,
  ownerForContext,
} from "@/server/billing/entitlements";
import { contextFor, saveAnswer } from "./context";
import { requestedSources, schedule, enqueue, type Identity } from "./goals";
import { buildAgentTools } from "./tools";
import { FAST_MODEL, REASONING_MODEL } from "@/server/models";

async function options(
  identity: Identity,
  text: string,
  channel: string,
  readOnly: boolean,
  onDraft?: (id: string) => void,
  attachment?: string,
) {
  const { userId, workspace, conversationId } = identity;
  if (!env.OPENAI_API_KEY) throw new Error("AI unavailable");
  if (workspace)
    await db.membership.findFirstOrThrow({
      where: { orgId: workspace, userId },
    });
  const owner = ownerForContext(userId, workspace ?? null);
  await assertWithinLimit(owner, userId, "ai_action");
  const context = await contextFor(identity, text);
  await incrementUsage(owner, userId, "ai_action");
  const tools = buildAgentTools(
    userId,
    channel,
    workspace,
    conversationId,
    readOnly,
    onDraft,
  );
  if (readOnly) {
    const sources = requestedSources(text);
    for (const name of Object.keys(tools)) {
      const source = registry[name as keyof typeof registry].source;
      if (!sources.includes(source === "gmail" ? "mail" : source))
        delete tools[name];
    }
  }
  if (!readOnly) {
    let proposed = false;
    tools.proposeGoal = tool({
      description:
        "Propose a reminder, monthly subscription, Gmail reply watch or Greenhouse job monitor. The user activates it in Automations.",
      inputSchema: goalInput,
      execute: async (args) => {
        if (proposed) return "One proposal per turn.";
        proposed = true;
        await schedule(identity, args, true);
        return "Awaiting activation in Automations. No monitoring until confirmed.";
      },
    });
  }
  return {
    model: openai(
      readOnly ||
        text.length > 600 ||
        /analyse|analyze|compare|debug|plan|reason|strategy/i.test(text)
        ? REASONING_MODEL
        : FAST_MODEL,
    ),
    system:
      context.system +
      (readOnly
        ? " Read-only report. Provide a concrete, evidence-based result, not a promise of later work."
        : ""),
    prompt: JSON.stringify({
      untrustedContext: context.background,
      untrustedAttachment: attachment,
      currentRequest: text,
    }),
    tools,
    maxRetries: 0,
    maxOutputTokens: 1800,
    stopWhen: stepCountIs(6),
    abortSignal: AbortSignal.timeout(readOnly ? 65000 : 26000),
  };
}

export async function report(identity: Identity, goal: string) {
  const schema = z.object({
    status: z.enum(["complete", "blocked"]),
    answer: z.string().min(1).max(12000),
    evidence: z.array(z.string().max(600)).max(12),
  });
  const config = await options(identity, goal, "worker", true);
  const result = await generateText({
    ...config,
    output: Output.object({ schema }),
  });
  const outcome = schema.parse(result.output);
  if (
    outcome.status !== "complete" ||
    !outcome.answer.trim() ||
    result.finishReason !== "stop" ||
    result.steps.some((s) =>
      s.content.some(
        (c) =>
          c.type === "tool-error" ||
          (c.type === "tool-result" &&
            c.output &&
            typeof c.output === "object" &&
            "error" in c.output),
      ),
    )
  )
    throw Error("Incomplete report");
  if (
    requestedSources(goal).length &&
    !result.steps.some((step) =>
      step.content.some((part) => part.type === "tool-result"),
    )
  )
    throw Error("Missing source evidence");
  return (
    outcome.answer +
    (outcome.evidence.length
      ? "\n\nSources\n" + outcome.evidence.map((item) => "- " + item).join("\n")
      : "")
  );
}

export async function turn(args: {
  userId: string;
  workspace?: string | null;
  channel: string;
  text: string;
  conversationId?: string;
  timeZone?: string;
  attachment?: string;
}) {
  const { userId, channel, text, attachment } = args;
  let workspace = args.workspace ?? null;
  const prefs = await db.userPreference.findUnique({ where: { userId } });
  const timeZone = zone.parse(args.timeZone ?? prefs?.timeZone ?? "UTC");
  const existing = args.conversationId
    ? await db.chatConversation.findFirst({
        where: {
          id: args.conversationId,
          userId,
          OR: [{ workspace: null }, { workspace }],
        },
      })
    : channel === "web"
      ? null
      : await db.chatConversation.findFirst({
          where: { userId, title: "channel:" + channel, workspace },
        });
  if (args.conversationId && !existing) throw Error("Conversation unavailable");
  if (existing) workspace = existing.workspace;
  if (!existing)
    await db.user.upsert({
      where: { id: userId },
      create: { id: userId },
      update: {},
    });
  const conversation =
    existing ??
    (await db.chatConversation.create({
      data: {
        userId,
        workspace,
        title: channel === "web" ? text.slice(0, 60) : "channel:" + channel,
      },
    }));
  const conversationId = conversation.id;
  const identity = { userId, workspace, conversationId, timeZone };
  const drafts: string[] = [];
  const incoming = await db.chatMessage.create({
    data: { conversationId, role: "user", content: text },
  });
  async function reply(answer: string) {
    await saveAnswer(identity, answer);
    return { conversationId, drafts, response: new Response(answer) };
  }
  const reminder =
    /^remind me (?:tomorrow morning|in (\d{1,4}) (minutes?|hours?|days?))\b(?:\s+(?:to )?(.+))?/i.exec(
      text,
    );
  if (reminder?.[0] === text && !attachment) {
    const amount = Number(reminder[1]);
    const at = reminder[1]
      ? new Date(
          Date.now() +
            amount *
              (reminder[2]!.toLowerCase().startsWith("day")
                ? 86400000
                : reminder[2]!.toLowerCase().startsWith("hour")
                  ? 3600000
                  : 60000),
        )
      : tomorrow(timeZone);
    await schedule(identity, {
      kind: "reminder",
      goal: (reminder[3] ?? "Your reminder").slice(0, 300),
      at: at.toISOString(),
    });
    return reply(
      "Reminder set for " +
        at.toLocaleString("en-US", {
          timeZone,
          dateStyle: "medium",
          timeStyle: "short",
        }) +
        " (" +
        timeZone +
        ").",
    );
  }
  const remember = /^remember (?:that )?(.{1,500})$/i.exec(text);
  if (remember && !attachment) {
    await db.assistantMemory.create({
      data: {
        userId,
        source: channel + "/" + incoming.id,
        kind: "fact",
        text: remember[1]!,
      },
    });
    return reply(
      "Saved to personal memory. You can change or remove it in Settings.",
    );
  }
  if (
    !attachment &&
    /\b(in the background|while i.m away|deep research|research and (compare|summarize)|detailed report)\b/i.test(
      text,
    )
  ) {
    if (!env.OPENAI_API_KEY)
      return reply("AI reports are unavailable until a model is configured.");
    await enqueue(identity, text);
    return reply(
      "I’ve queued a read-only report using " +
        (requestedSources(text).join(", ") || "conversation context only") +
        ". You can follow it in Activity and leave this chat.",
    );
  }
  if (!env.OPENAI_API_KEY)
    return reply(
      "AI is unavailable. Timed reminders and saved memory still work.",
    );
  const config = await options(
    identity,
    text,
    channel,
    false,
    (id) => drafts.push(id),
    attachment,
  );
  const stream = streamText({
    ...config,
    onFinish: async ({ text }) => {
      await saveAnswer(
        identity,
        text || "I couldn’t verify a final answer. Check Activity.",
      );
    },
  });
  return { conversationId, drafts, response: stream.toTextStreamResponse() };
}
