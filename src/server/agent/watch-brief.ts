import "server-only";
import { watchBriefPrefix, type BriefWatches } from "@/lib/brief-request";
import {
  cityAlertInput,
  githubRepository,
  jobLink,
  openingKey,
  type Goal,
} from "@/lib/goal";
import { db } from "@/server/db";
import { changedJobFields, cityReceipt } from "./job-providers";
import { releaseMessage } from "./releases";
import { day, type Identity } from "./goals";

const limit = 3;
type Kind = "opening" | "release";
type Change = {
  source: string | null;
  watchKey: string | null;
  board: NonNullable<Goal["board"]> | null;
  company: string | null;
  jobId: string | null;
  cityAlert: unknown;
  repository: string | null;
  createdAt: Date;
  message: string;
};

// Select the latest successful change before testing unread status. Dismissing
// a closure must not resurface a previous "opening updated" for that watch.
// The wake number breaks timestamp ties, including after a worker restart.
function latest(userId: string, kind: Kind, now: Date) {
  return db.$queryRaw<Change[]>`
    SELECT t.scope->>'source' AS source, t.scope->>'watchKey' AS "watchKey",
           t.scope->>'board' AS board, t.scope->>'company' AS company,
           t.scope->>'jobId' AS "jobId", t.scope->>'repository' AS repository,
           t.scope->'cityAlert' AS "cityAlert",
           e."createdAt", e.message
    FROM assistant_tasks t
    CROSS JOIN LATERAL (
      SELECT "createdAt", message, seen FROM assistant_events
      WHERE "taskId" = t.id AND key ~ '^wake:[1-9][0-9]{0,2}$'
      ORDER BY "createdAt" DESC, length(key) DESC, key DESC LIMIT 1
    ) e
    WHERE t.user_id = ${userId} AND t.workspace IS NULL AND t.kind = ${kind}
      AND t.scope->>'kind' = t.kind AND NOT t.paused AND t."expiresAt" > ${now}::timestamptz
      AND t.state IN ('waiting_for_event', 'running', 'verifying', 'completed')
      AND NOT e.seen AND e."createdAt" BETWEEN ${new Date(+now - 7 * day)}::timestamptz AND ${now}::timestamptz
    ORDER BY e."createdAt" DESC, t.id LIMIT ${limit + 1}`.catch(() => null);
}

// Rebuild destinations from the validated watch. Never replay alert Markdown,
// user labels, posting text or arbitrary tag names in a new conversation.
const boards: Record<string, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  "lever-eu": "Lever EU",
  ashby: "Ashby",
  smartrecruiters: "SmartRecruiters",
};

function opening(row: Change, hi: boolean) {
  const url = jobLink(row.board, row.company, row.jobId);
  const parsed = cityAlertInput.nullable().safeParse(row.cityAlert);
  if (!parsed.success) return;
  const city = parsed.data ?? undefined;
  if (
    !url ||
    row.source !== (row.board ?? "greenhouse") ||
    (city && row.board !== "lever" && row.board !== "lever-eu") ||
    row.watchKey !== openingKey(url, city)
  )
    return;
  const board = row.board ?? "greenhouse";
  const supportsLegacy = board !== "ashby" && board !== "smartrecruiters";
  let status: string;
  if (row.message === "This opening is no longer listed. " + url) {
    status = hi ? "Ab listed nahi hai" : "No longer listed";
  } else if (city) {
    if (row.message !== cityReceipt(city, url)) return;
    const listed = city.mode === "listed";
    status = hi
      ? city.label + (listed ? " mein listed hai" : " mein ab listed nahi hai")
      : (listed ? "Listed in " : "No longer listed in ") + city.label;
  } else if (supportsLegacy && row.message.startsWith("Opening updated · ")) {
    // A legacy goal may itself end in a plausible list of changed fields.
    if (!row.message.endsWith("\n\n[View opening](" + url + ")")) return;
    status = hi ? "Job badli hai" : "Opening updated";
  } else {
    if (supportsLegacy && !row.message.startsWith("Job · ")) return;
    const fields = changedJobFields(board, row.message, url);
    if (!fields) return;
    const list =
      fields.length === 1
        ? fields[0]
        : fields.slice(0, -1).join(", ") +
          (hi ? " aur " : " and ") +
          fields.at(-1);
    status = (hi ? "Job mein badlav · " : "Updated · ") + list;
  }
  return (
    status +
    " · [" +
    row.company +
    " · " +
    boards[row.source] +
    "](" +
    url +
    ")"
  );
}

function release(row: Change, hi: boolean) {
  const repo = githubRepository.safeParse(row.repository);
  if (
    !repo.success ||
    row.source !== "GitHub releases" ||
    row.watchKey !== "release:" + repo.data
  )
    return;
  const url = "https://github.com/" + repo.data + "/releases";
  const marker = "\n\n[View release](" + url + "/tag/";
  const encoded = row.message.split(marker)[1]?.slice(0, -1);
  if (!encoded) return;
  let tag: string;
  try {
    tag = decodeURIComponent(encoded);
    if (tag.length > 160 || row.message !== releaseMessage(repo.data, tag))
      return;
  } catch {
    return;
  }
  // Keep nonstandard tags out of both Markdown and URL paths.
  const simple = /^v?\d+(?:\.\d+)*$/i.test(tag);
  const target = simple ? url + "/tag/" + tag : url;
  const version = simple ? " · " + tag : "";
  return (
    (hi ? "Nayi release" : "New release") +
    " · [" +
    repo.data +
    version +
    "](" +
    target +
    ")"
  );
}

export async function watchBrief(
  { userId, timeZone }: Pick<Identity, "userId" | "timeZone">,
  { jobs, releases, hinglish: hi }: BriefWatches,
) {
  const now = new Date();
  const stamp = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  async function section(kind: Kind) {
    const rows = await latest(userId, kind, now);
    const title = kind === "opening" ? "Jobs" : "GitHub releases";
    const lines = [title];
    let partial = !rows;
    for (const row of rows?.slice(0, limit) ?? []) {
      const item = kind === "opening" ? opening(row, hi) : release(row, hi);
      if (item) lines.push("• " + stamp.format(row.createdAt) + " · " + item);
      else partial = true;
    }
    if (partial)
      lines.push(
        hi
          ? "Saare updates verify nahi ho paaye."
          : "I couldn’t verify all updates.",
      );
    if (rows?.length === 0)
      lines.push(
        hi ? "Koi naya unread update nahi hai." : "No unread updates.",
      );
    if (rows && rows.length > limit)
      lines.push(
        hi ? "Baaki updates Activity mein dekho." : "More updates in Activity.",
      );
    return lines.join("\n\n");
  }
  const sections = await Promise.all([
    ...(jobs ? [section("opening")] : []),
    ...(releases ? [section("release")] : []),
  ]);
  const title = hi
    ? "Pichhle 7 din ke saved unread updates"
    : "Saved unread changes in the last 7 days";
  return [watchBriefPrefix + title + " (" + timeZone + ")", ...sections].join(
    "\n\n",
  );
}
