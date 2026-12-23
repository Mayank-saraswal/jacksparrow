import "server-only";
import { resolveMailPlugin } from "@/server/mail/provider";
import { accountKey } from "./binding";
import type { Identity } from "./goals";

// One provider per source per report. Store only the non-secret account
// fingerprints already used to bind drafts. Reject ambiguous alternatives.
export async function reportBindings(
  { userId, workspace }: Identity,
  goal: string,
  sources: string[],
) {
  const accounts: Record<string, string> = {};
  await Promise.all(
    sources.map(async (source) => {
      let plugin = source;
      if (source === "mail") {
        const requested = ["gmail", "outlook"].filter((name) =>
          new RegExp("\\b" + name + "\\b", "i").test(goal),
        );
        if (requested.length > 1) throw Error("Select one mailbox");
        plugin =
          requested[0] ?? (await resolveMailPlugin({ kind: "user", userId }));
      }
      if (source === "tasks") {
        const requested = ["asana", "todoist"].filter((name) =>
          new RegExp("\\b" + name + "\\b", "i").test(goal),
        );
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
