// Same POST → durable worker → GET as the ordinary client. Only the retrieval
// mode and the two offline provider substitutes vary between processes.
import { expect, it, vi, type Mock } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import * as api from "@/server/memory/recall";
import { editMemory, forget, memories } from "@/server/memory/records";
import { enrich } from "@/server/memory/enrich";

const profiles = [
  ["Harbor route", "Ferry", "Rail", "Tram", "Ira", "Tea", "Flute"],
  ["Plate glaze", "Cobalt", "Indigo", "Quartz", "Nila", "Juice", "Violin"],
  ["कला समूह", "कमल", "आम", "नीम", "Aman", "Cocoa", "Tabla"],
  ["Museum wing", "North", "East", "South", "Ravi", "Mint", "Trumpet"],
  ["Saffron stall", "Tulip", "Poppy", "Iris", "Zara", "Plum", "Guitar"],
  ["किताब योजना", "बादल", "समीर", "नदी", "Asha", "Melon", "Drums"],
] as const;

type Expected = {
  value: string;
  source: string;
  at: number;
  start?: string;
  version: number;
};
type Fake = { user: string; stream: Mock; memoryEmbed: Mock; send: Mock };
type Chat = (text: string, id?: string) => Promise<Response>;
export function temporalBench(fake: Fake, chat: Chat) {
  const arm = process.env.M10_ARM;
  if (!arm) return;
  it.each(profiles.map((_, i) => i))(
    "M10 paired session history %i",
    async (n) => {
      const [topic, a, b, c, name, drink, music] = profiles[n]!;
      const space = { userId: fake.user, workspace: null };
      const address = (x: string) => topic + " is " + x;
      const phrase = (en: string, hi: string) => (n % 2 ? hi : en);
      const sends = fake.send.mock.calls.length;
      const from = "2023-03-20",
        change = "2024-05-18";
      const dated = (when: string) =>
        phrase(
          "What was " + topic + " on " + when + "?",
          topic + " " + when + " ko kya tha?",
        );
      const current = phrase(
        "What is the current saved " + topic + "?",
        topic + " ka saved faisla ab kya hai?",
      );
      const put = async (
        cmd: string,
        value: string,
        start?: string,
        version = 1,
      ): Promise<Expected> => {
        const r = await chat(cmd);
        await r.text();
        const id = r.headers.get("x-conversation-id")!;
        const m = await db.chatMessage.findFirstOrThrow({
          where: { conversationId: id, role: "user", content: cmd },
        });
        return {
          value,
          source: "web/" + m.id,
          at: m.createdAt.getTime(),
          start,
          version,
        };
      };
      const save = (v: string, d: string) =>
        put(
          phrase(
            "Remember that as of " + d + ", ",
            "Yaad rakho ki " + d + " se ",
          ) + address(v),
          address(v),
          d,
        );
      const first = await save(a, from);
      // Stagger prior sessions. No production messages or shared account data.
      const archives = Array.from({ length: 206 }, (_, i) => ({
        id: randomUUID(),
        userId: space.userId,
        title: "Training log " + i,
        createdAt: new Date(Date.UTC(2024, 0, 1 + i)),
      }));
      await db.chatConversation.createMany({ data: archives });
      await db.chatMessage.createMany({
        data: archives.map(({ id, createdAt }, i) => ({
          conversationId: id,
          createdAt,
          role: "user",
          content: "Reading exercise " + i,
        })),
      });
      const noise = Array.from({ length: 212 }, (_, i) => ({
        userId: space.userId,
        kind: "fact",
        source: "manual",
        text: "Practice card " + i + " is filed",
      }));
      const foreign = randomUUID();
      await db.user.create({ data: { id: foreign } });
      await db.assistantMemory.createMany({
        data: [
          ...noise,
          {
            userId: foreign,
            kind: "fact",
            source: "manual",
            text: address("outofscope"),
          },
        ],
      });
      const second = await save(b, change);
      const note = async (text: string) =>
        put(phrase("Remember that ", "Yaad rakho ki ") + text, text);
      const person = await note(name + " Studio city is Lisbon");
      await note(name + " Club city is Manila");
      const status = await note("Quartet instrument is not " + music);
      await note("Winter venue is Oak");
      await note("Winter venue is Elm");
      await note("Shayad lunch table is round");
      const confined = await put(
        "Remember in this chat: Weather vane is outofscope",
        "Weather vane is outofscope",
      );
      expect(confined.source).toMatch(/^web\//);
      const record = await editMemory(space, {
        kind: "fact",
        text: "Favorite drink is " + drink,
        semantic: true,
      });
      const [claim] = await db.$queryRaw<
        { lease: string }[]
      >`UPDATE memory_index SET job='claimed',attempt=1,due=now()+interval '1 minute' WHERE id=${record.id} RETURNING due::text AS lease`;
      expect(
        await enrich({
          id: record.id,
          version: 1,
          attempt: 1,
          lease: claim!.lease,
        }),
      ).toBe(1);
      const observed = (await memories(space)).find((r) => r.id === record.id)!;
      const alias = {
        value: record.text,
        at: observed.sourceAt.getTime(),
        source: record.source,
        version: 1,
      };
      // Instrumentation captures the returned evidence even when the answer is
      // fully deterministic. The provider knows neither the query labels nor IDs.
      const impl = fake.stream.getMockImplementation();
      let facts: api.Fact[] = [],
        contextBytes = 0,
        model = 0;
      const original = api.recall;
      const spy = vi.spyOn(api, "recall").mockImplementation(async (s, q) => {
        const mode = arm === "lexical" || arm === "hybrid" ? arm : undefined;
        const chosen = await original(s, q, mode);
        // Broad-context diagnostic: fill the same 12 slots with other currently
        // eligible notes only on open searches, never expand exact/date/skip.
        if (
          arm === "large" &&
          !/\d{4}-|current saved|saved faisla|skip memory|settle on|decide hua/i.test(
            q,
          )
        ) {
          const extra = await original(s, "my memories", "lexical");
          for (const r of extra) {
            if (chosen.some((x) => x.id === r.id)) continue;
            if (
              chosen.length >= 12 ||
              Buffer.byteLength(JSON.stringify([...chosen, r])) > 3600
            )
              break;
            chosen.push(r);
          }
        }
        facts = chosen;
        return chosen;
      });
      fake.stream.mockImplementation(
        ({
          prompt,
          onFinish,
        }: {
          prompt: string;
          onFinish: (data: unknown) => Promise<void>;
        }) => {
          const ctx = (JSON.parse(prompt) as { untrustedContext: string })
            .untrustedContext;
          model++;
          contextBytes += Buffer.byteLength(ctx);
          const text =
            (JSON.parse(ctx) as { facts?: api.Fact[] }).facts
              ?.map((r) => r.text)
              .join(" / ") || "No evidence";
          return {
            toTextStreamResponse: () =>
              new Response(
                new ReadableStream({
                  async start(controller) {
                    await onFinish({
                      text,
                      finishReason: "stop",
                      totalUsage: {},
                    });
                    controller.enqueue(new TextEncoder().encode(text));
                    controller.close();
                  },
                }),
              ),
          };
        },
      );
      const seen = new Set<string>();
      const ask = async (
        family: string,
        q: string,
        expected?: Expected,
        day?: string,
      ) => {
        contextBytes = 0;
        facts = [];
        model = 0;
        const calls = fake.memoryEmbed.mock.calls.length;
        const start = performance.now();
        const r = await chat(q);
        const text = await r.text(),
          ms = performance.now() - start;
        const id = r.headers.get("x-conversation-id")!;
        expect(id).toBeTruthy();
        expect(seen.has(id)).toBe(false);
        seen.add(id);
        const persisted = await db.chatMessage.findFirstOrThrow({
          where: { conversationId: id, role: "assistant" },
        });
        expect(text).toBe(persisted.content);
        const rows = facts as api.Fact[];
        const exact = (v: api.Fact) =>
          v.text === expected?.value &&
          v.source === expected.source &&
          v.sourceAt.getTime() === expected.at &&
          v.version === expected.version &&
          (!expected.start || v.validFrom === expected.start) &&
          (!day || v.asOf === day);
        const hit = rows.slice(0, 3).some(exact);
        const answer = expected
          ? text.split("\n")[0] === expected.value &&
            (!day || text.includes("as of " + day)) &&
            (!expected.start || text.includes("effective " + expected.start))
          : text === "No evidence" || text.includes("couldn’t verify");
        const leak = /outofscope/.test(text + JSON.stringify(rows));
        expect(leak).toBe(false);
        const evidence = expected ? hit && rows.length === 1 : !rows.length;
        console.log(
          "M10RESULT",
          JSON.stringify({
            arm,
            n,
            family,
            positive: !!expected,
            day: !!day,
            answer,
            evidence,
            hit,
            leak,
            found: Math.min(3, rows.length),
            extra: rows.length - Number(hit),
            ms,
            model,
            embed: fake.memoryEmbed.mock.calls.length - calls,
            contextBytes,
            bytes: Buffer.byteLength(JSON.stringify(rows)),
          }),
        );
      };
      try {
        await ask("historical", dated("2023-09-14"), first, "2023-09-14");
        await ask("before-history", dated("2023-03-19"));
        await ask("boundary", dated(change), second, change);
        await ask("current", current, second);
        const update = await put(
          phrase("Remember correction: ", "Yaad rakho ki sudhar: ") +
            address(c),
          address(c),
          change,
          2,
        );
        await ask("correction", current, update);
        await ask("retrospective", dated("2024-10-10"), update, "2024-10-10");
        await ask("earlier-interval", dated(from), first, from);
        await ask(
          "qualified",
          name + phrase(" Studio city?", " Studio city batao"),
          person,
        );
        await ask("ambiguous", name + phrase(" city?", " city kya hai?"));
        await ask("conflict", "Winter venue?");
        await ask("uncertain", "Lunch table?");
        await ask(
          "negation",
          phrase("Quartet instrument?", "Quartet instrument batao"),
          status,
        );
        await ask("literal", "Favorite drink?", alias);
        await ask("alias", phrase("Any chai?", "Chai batao"), alias);
        await ask("private-thread", "Weather vane?");
        await ask("skip", "Skip memory and tell me my favorite drink");
        await ask(
          "anaphora",
          phrase("What did we settle on?", "Kya decide hua?"),
        );
        const target = (await memories(space)).find(
          (r) => r.source === update.source,
        );
        if (target) await forget(space, target.id, target.version);
        await ask("forget-current", current);
        await ask("forget-history", dated("2025-02-12"));
        await ask("surviving", dated("2024-05-17"), first, "2024-05-17");
        expect(seen.size).toBe(20);
        expect(fake.send.mock.calls.length).toBe(sends);
      } finally {
        spy.mockRestore();
        if (impl) fake.stream.mockImplementation(impl);
        else fake.stream.mockReset();
      }
    },
    180000,
  );
}
