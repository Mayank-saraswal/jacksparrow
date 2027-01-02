import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { isGitHubRepositoryLookup } from "@/lib/developer-request";
import {
  noticeHash,
  rawNotice,
  noticeJSON,
  type Notice,
  type FeedPage,
  type ReadPlan,
  type Progress,
} from "./notice-contract";

// An offline GitHub App registration for one already authorized PR. Both
// webhook secret and installation grant must come from the server registry.
const id = z.int().positive();
const deliveryGuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const slug = z.string().refine(isGitHubRepositoryLookup);
const descriptor = z.strictObject({
  endpoint: z
    .string()
    .max(2048)
    .regex(/^https:\/\/[a-z0-9.-]+\/[a-zA-Z0-9._/-]+$/),
  expires: id.max(8640000000000000),
  secret: z.string().regex(/^[a-f0-9]{64}$/),
  appId: id,
  hookId: id,
  installationId: id,
  repository: slug,
  repositoryId: id,
  pullId: id,
  number: id,
});
export type Trust = Readonly<z.infer<typeof descriptor>>;

const repository = z.object({ id, full_name: slug });
const sha = z.string().regex(/^(?!0{40}$)[a-f0-9]{40}$/);
const timestamp = z.iso
  .datetime()
  .max(24)
  .regex(/T\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/);
const pull = z.object({
  id,
  number: id,
  base: z.object({ repo: repository }),
  head: z.object({ sha }),
  state: z.enum(["open", "closed"]),
  draft: z.boolean(),
  merged: z.boolean(),
  closed_at: timestamp.nullable(),
  merged_at: timestamp.nullable(),
  updated_at: timestamp,
  message: z.never().optional(),
  errors: z.never().optional(),
});
const hint = z.strictObject({
  action: z.enum([
    "opened",
    "reopened",
    "synchronize",
    "closed",
    "ready_for_review",
    "converted_to_draft",
  ]),
  before: sha.optional(),
  after: sha.optional(),
  installation: z.object({ id, app_id: id.optional() }),
  repository,
  number: id,
  pull_request: pull,
  sender: z.object({ id }),
  organization: z.object({ id }).optional(),
  enterprise: z.object({ id }).optional(),
});

function invalid(): never {
  throw Error("Invalid GitHub pull request notice");
}

function target(t: Trust) {
  return noticeHash(
    "github/pull/v1",
    String(t.appId),
    String(t.installationId),
    String(t.repositoryId),
    t.repository.toLowerCase(),
    String(t.pullId),
    String(t.number),
  );
}

export function identity(t: Trust): string {
  if (
    !descriptor.safeParse(t).success ||
    t.expires <= Date.now() ||
    !URL.canParse(t.endpoint)
  )
    invalid();
  if (new URL(t.endpoint).href !== t.endpoint) invalid();
  // Re-enrollment must rotate the webhook secret, independent of URL or grant.
  return noticeHash("github/secret/v1", t.secret);
}

export function policy(t: Trust): string {
  const key = identity(t);
  return noticeHash(
    "github/registration/v1",
    t.endpoint,
    String(t.expires),
    String(t.hookId),
    t.repository,
    target(t),
    key,
  );
}

function matches(t: Trust, repo: z.infer<typeof repository>) {
  return (
    repo.id === t.repositoryId &&
    repo.full_name.toLowerCase() === t.repository.toLowerCase()
  );
}

// Bind the base, not a contributor's head repository. Never copy titles,
// branches, URLs or comments into the checkpoint or expose them as commands.
function facts(t: Trust, row: z.infer<typeof pull>) {
  const updated = Date.parse(row.updated_at);
  const closed = row.closed_at === null ? null : Date.parse(row.closed_at);
  const merged = row.merged_at === null ? null : Date.parse(row.merged_at);
  if (
    row.id !== t.pullId ||
    row.number !== t.number ||
    !matches(t, row.base.repo) ||
    !(updated > 0 && updated <= Date.now() + 5_000) ||
    (row.state === "closed") !== (closed !== null) ||
    (closed !== null && !(closed > 0 && closed <= updated)) ||
    row.merged !== (merged !== null) ||
    (merged !== null &&
      (closed === null || row.draft || !(merged > 0 && merged <= closed)))
  )
    invalid();
  return {
    updated,
    evidence: noticeHash(
      "github/evidence/v1",
      target(t),
      row.head.sha,
      row.state,
      String(row.draft),
      String(closed),
      String(merged),
    ),
  };
}

export async function verify(
  request: Request,
  t: Trust,
): Promise<Notice | null> {
  try {
    const binding = policy(t);
    if (request.url !== t.endpoint || request.signal.aborted) return null;
    const h = request.headers;
    const guid = h.get("x-github-delivery");
    const signature = h.get("x-hub-signature-256");
    const legacy = h.get("x-hub-signature");
    const kind = h.get("x-github-hook-installation-target-type");
    const app = h.get("x-github-hook-installation-target-id");
    if (
      h.has("authorization") ||
      h.has("x-slack-signature") ||
      h.has("x-goog-channel-id") ||
      h.get("x-github-event") !== "pull_request" ||
      h.get("x-github-hook-id") !== String(t.hookId) ||
      ((kind !== null || app !== null) &&
        (kind !== "integration" || app !== String(t.appId))) ||
      !guid ||
      !deliveryGuid.test(guid) ||
      (legacy !== null && !/^sha1=[a-f0-9]{40}$/.test(legacy)) ||
      !signature ||
      !/^sha256=[a-f0-9]{64}$/.test(signature)
    )
      return null;
    const bytes = await rawNotice(request);
    const expected = createHmac("sha256", t.secret).update(bytes).digest();
    if (
      !timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex")) ||
      request.signal.aborted ||
      binding !== policy(t)
    )
      return null;

    const parsed = hint.safeParse(noticeJSON(bytes));
    if (!parsed.success) return null;
    const {
      installation,
      repository,
      number,
      pull_request: row,
      action,
      before,
      after,
    } = parsed.data;
    if (
      installation.id !== t.installationId ||
      (installation.app_id !== undefined && installation.app_id !== t.appId) ||
      !matches(t, repository) ||
      number !== t.number ||
      (action === "closed") !== (row.state === "closed") ||
      (action === "ready_for_review" && row.draft) ||
      (action === "converted_to_draft" && !row.draft) ||
      (action === "synchronize"
        ? !before || before === after || after !== row.head.sha
        : before !== undefined || after !== undefined)
    )
      return null;
    const { updated, evidence } = facts(t, row);
    // GitHub signs bytes, not delivery headers or a fresh transport timestamp.
    // Even a valid signal is only a hint to re-read under a current grant.
    return {
      delivery: noticeHash(
        "github/delivery/v1",
        String(t.appId),
        String(t.hookId),
        guid.toLowerCase(),
      ),
      semantic: noticeHash("github/hint/v1", evidence, String(updated), action),
    };
  } catch {
    return null;
  }
}

function cursor(binding: string, updated: number, evidence: string) {
  return (
    String(updated) +
    "." +
    noticeHash("github/read/v1", binding, String(updated), evidence)
  );
}

function prior(binding: string, p: Progress) {
  if (p.page !== null || p.reset !== false) invalid();
  if (p.cursor === null && p.checkpoint === null) return 0;
  if (
    typeof p.cursor !== "string" ||
    !/^[1-9]\d{0,14}\.[a-f0-9]{64}$/.test(p.cursor) ||
    typeof p.checkpoint !== "string" ||
    !/^[a-f0-9]{64}$/.test(p.checkpoint)
  )
    invalid();
  const updated = Number.parseInt(p.cursor, 10);
  if (p.cursor !== cursor(binding, updated, p.checkpoint)) invalid();
  return updated;
}

export function plan(t: Trust, p: Progress): ReadPlan {
  prior(policy(t), p);
  return {
    path: "repos/" + t.repository + "/pulls/" + t.number,
    params: new URLSearchParams(),
  };
}

export function project(t: Trust, p: Progress, input: unknown): FeedPage {
  const binding = policy(t);
  const previous = prior(binding, p);
  const parsed = pull.safeParse(input);
  if (!parsed.success) invalid();
  const { updated, evidence } = facts(t, parsed.data);
  // updated_at is coarse. A same-second contradiction is unordered, not
  // evidence of a reversal. Leave the previous receipt in place.
  if (updated < previous || (updated === previous && evidence !== p.checkpoint))
    invalid();
  return { next: null, cursor: cursor(binding, updated, evidence), evidence };
}
