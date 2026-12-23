import "server-only";
import { resolveMailPlugin } from "@/server/mail/provider";
import { z } from "zod";
import { accountKey } from "./binding";
import type { Identity } from "./goals";

export const reportChoice = z.enum(["gmail", "outlook", "todoist", "asana"]);
export type ReportChoice = z.infer<typeof reportChoice>;
export function choiceFor(goal: string) {
  const has = (app: ReportChoice) =>
    new RegExp("\\b" + app + "\\b", "i").test(goal);
  if (has("gmail") && has("outlook")) return "mailbox";
  if (has("asana") && has("todoist")) return "task app";
}

// One provider per source per report. Store only the non-secret account
// fingerprints already used to bind drafts. Reject ambiguous alternatives.
export async function reportBindings(
  { userId, workspace }: Identity,
  goal: string,
  sources: string[],
  selected?: ReportChoice,
) {
  const accounts: Record<string, string> = {};
  await Promise.all(
    sources.map(async (source) => {
      let plugin = source;
      if (source === "mail") {
        const requested = ["gmail", "outlook"].filter((name) =>
          new RegExp("\\b" + name + "\\b", "i").test(goal),
        );
        if (requested.length > 1) {
          if (selected !== "gmail" && selected !== "outlook")
            throw Error("Select one mailbox");
          requested.splice(0, 2, selected);
        }
        plugin =
          requested[0] ?? (await resolveMailPlugin({ kind: "user", userId }));
      }
      if (source === "tasks") {
        const requested = ["asana", "todoist"].filter((name) =>
          new RegExp("\\b" + name + "\\b", "i").test(goal),
        );
        if (
          requested.length === 2 &&
          (selected === "asana" || selected === "todoist")
        )
          requested.splice(0, 2, selected);
        if (requested.length !== 1) throw Error("Select one task app");
        plugin = requested[0]!;
      }
      const owner =
        plugin === "hubspot" ? workspace && "org:" + workspace : userId;
      if (!owner) throw Error("Select a workspace");
      accounts[plugin] = await accountKey(owner, plugin);
    }),
  );
  return accounts;
}

export function pinnedMailbox(accounts?: Record<string, string>) {
  if (accounts?.gmail) return "gmail";
  if (accounts?.outlook) return "outlook";
  return undefined;
}
