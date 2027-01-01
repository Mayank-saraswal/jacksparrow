import { TemporaryReadFailure } from "@/server/rate-limit";
import { inStep } from "@/server/scale/scope";
import { sensitive } from "@/server/privacy/content";
import "server-only";
import { cloudPlugins } from "@/lib/cloud-request";
import type { ToolSet } from "ai";
import { z } from "zod";
import { db } from "@/server/db";
import { resolveMailPlugin } from "@/server/mail/provider";
import { pinnedMailbox } from "./read-grants";
import { calendarStep } from "@/server/scale/steps";
import { checkpoint, type Fence } from "@/server/scale/intent";
import { accountKey } from "./binding";

const output = z.union([
  z.string(),
  z.array(z.json()),
  z.record(z.string(), z.json()),
]);
function policy(source: string, write = false, organization = false) {
  return {
    source,
    scope: organization ? "organization" : "personal",
    mode: write ? "draft" : "read",
    risk: write ? "external" : "private",
    timeoutMs: 12000,
    retries: 0,
    verification: write ? "approval and receipt" : "schema",
    output,
  } as const;
}
const mail = policy("mail"),
  calendar = policy("googlecalendar", true),
  crm = policy("hubspot", false, true),
  desk = policy("support", false, true);
export const registry = {
  proposeGoal: {
    ...policy("automations", true),
    risk: "local",
    verification: "activation",
  },
  findGoogleContact: policy("googlecontacts"),
  readGoogleSlides: policy("googleslides"),
  findDriveFiles: policy("googledrive"),
  readGoogleDoc: policy("googledocs"),
  readSheetCells: policy("googlesheets"),
  githubRepositories: policy("github"),
  githubRepository: policy("github"),
  githubPullRequest: policy("github"),
  vercelDeployments: policy("vercel"),
  railwayProjects: policy("railway"),
  ...Object.fromEntries(cloudPlugins.map((id) => [id, policy(id)])),
  oneDriveRoot: policy("onedrive"),
  outlookAgenda: policy("outlookcalendar"),
  powerBIWorkspaces: policy("powerbi"),
  listThreads: mail,
  getThread: mail,
  listEvents: policy("googlecalendar"),
  calendarBrief: policy("googlecalendar"),
  calendarConflict: policy("googlecalendar"),
  calendarReceipt: policy("googlecalendar"),
  gmailBrief: policy("gmail"),
  gmailReceipt: policy("gmail"),
  summarizeThread: mail,
  searchSemantic: policy("gmail"),
  sendEmail: policy("gmail", true),
  createEvent: calendar,
  deleteEvent: calendar,
  respondInvite: calendar,
  bulkArchive: policy("mail", true),
  bulkLabel: policy("mail", true),
  snoozeThread: policy("mail", true),
  scheduleSend: policy("gmail", true),
  hubspotFindContact: crm,
  hubspotContactContext: crm,
  hubspotLogEmail: policy("hubspot", true, true),
  hubspotCreateTask: policy("hubspot", true, true),
  notionSearch: policy("notion"),
  notionCreatePage: policy("notion", true),
  notionAppendBlock: policy("notion", true),
  linearListTeams: policy("linear", false, true),
  jiraListProjects: policy("jira", false, true),
  searchIssues: policy("issues", false, true),
  createIssue: policy("issues", true, true),
  meetingAvailableProviders: policy("connections"),
  schedulingListEventTypes: policy("scheduling"),
  insertSchedulingLink: policy("scheduling"),
  taskListProjects: policy("tasks"),
  createTask: policy("tasks", true),
  firefliesListMeetings: policy("fireflies"),
  firefliesGetTranscript: policy("fireflies"),
  supportFindTicket: desk,
  supportTicketContext: desk,
  supportCreateTicket: policy("support", true, true),
  supportReplyTicket: policy("support", true, true),
  supportUpdateTicket: policy("support", true, true),
};

export function temporarilyBusy(result: unknown) {
  return (
    typeof result === "object" &&
    !!result &&
    "error" in result &&
    result.error === "Service temporarily busy. Try again later."
  );
}

export function gateTools(
  tools: ToolSet,
  userId: string,
  orgId: string | null,
  readOnly: boolean,
  accounts?: Record<string, string>,
  fence?: Fence,
) {
  const allowed: ToolSet = {};
  let budget = 10;
  for (const [name, rule] of Object.entries(registry)) {
    const definition = tools[name];
    const execute = definition?.execute;
    if (
      !definition ||
      !execute ||
      (readOnly && rule.mode === "draft") ||
      (!orgId && rule.scope === "organization")
    )
      continue;
    // AI SDK validates the original inputSchema before invoking this wrapper.
    allowed[name] = {
      ...definition,
      // Zod validates optional arguments on the server.
      strict: false,
      execute: async (input, options) => {
        if (--budget < 0 || options.abortSignal?.aborted)
          return { error: "stopped" };
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          let binding:
            | { owner: string; plugin: string; key: string }
            | undefined;
          if (rule.scope === "organization")
            await db.membership.findFirstOrThrow({
              where: { userId, orgId: orgId! },
            });
          if (
            rule.mode === "read" &&
            ((accounts && rule.source === "tasks") ||
              ![
                "tasks",
                "scheduling",
                "connections",
                "issues",
                "support",
              ].includes(rule.source))
          ) {
            const plugin =
              rule.source === "mail"
                ? (pinnedMailbox(accounts) ??
                  (await resolveMailPlugin({ kind: "user", userId })))
                : rule.source === "tasks"
                  ? accounts?.asana
                    ? "asana"
                    : "todoist"
                  : rule.source;
            const owner =
              rule.scope === "organization" ? "org:" + orgId : userId;
            const current = await accountKey(owner, plugin);
            binding = { owner, plugin, key: current };
            if (accounts && current !== accounts[plugin])
              return { error: "Authorization changed" };
          }
          if (fence) await checkpoint(fence, "active");
          const timeout = new AbortController();
          const signal = options.abortSignal
            ? AbortSignal.any([timeout.signal, options.abortSignal])
            : timeout.signal;
          const check = async () => {
            if (
              binding &&
              binding.key !== (await accountKey(binding.owner, binding.plugin))
            )
              throw Error("Authorization changed");
          };
          const invoke = (): Promise<unknown> =>
            inStep(
              options.toolCallId,
              signal,
              binding?.key,
              check,
              async () => {
                const result: unknown = await execute(input, {
                  ...options,
                  abortSignal: signal,
                });
                return result;
              },
            );
          const result: unknown = await Promise.race([
            fence &&
            !orgId &&
            name === "listEvents" &&
            binding?.plugin === "googlecalendar"
              ? calendarStep(
                  { ...fence, signal: AbortSignal.any([fence.signal, signal]) },
                  userId,
                  binding.key,
                  input,
                  invoke,
                )
              : invoke(),
            new Promise<never>((_, fail) => {
              timer = setTimeout(() => {
                timeout.abort(new DOMException("timeout", "TimeoutError"));
                fail(new Error("timeout"));
              }, rule.timeoutMs);
            }),
          ]);
          if (
            binding &&
            binding.key !== (await accountKey(binding.owner, binding.plugin))
          )
            return { error: "Authorization changed" };
          if (fence) await checkpoint(fence, "active");
          const raw = JSON.stringify(result);
          if (!raw || raw.length > 48000 || sensitive(raw))
            return { error: "Narrow your search" };
          const parsed = rule.output.parse(JSON.parse(raw));
          if (typeof parsed === "object" && "error" in parsed)
            return {
              error:
                "Tool unavailable. Check permissions or refine the request.",
            };
          return parsed;
        } catch (error) {
          if (error instanceof TemporaryReadFailure)
            return { error: "Service temporarily busy. Try again later." };
          return {
            error: "Could not verify result. Check access and Activity.",
          };
        } finally {
          clearTimeout(timer);
        }
      },
    };
  }
  return allowed;
}
