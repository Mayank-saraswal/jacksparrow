import "server-only";
import { z } from "zod";
import {
  bulkArchiveSchema,
  bulkLabelSchema,
  OPERATION_PATH,
} from "@/lib/pending-kinds";
import { db } from "@/server/db";
import { hash } from "@/server/scale/intent";
import { readJson } from "@/server/scale/mail-reader";
import {
  connector,
  currentScope,
  DispatchBlocked,
  providerFetch,
} from "@/server/scale/scope";
import { getTenant } from "@/server/scale/tenant";
import { actionBinding } from "./binding";
import { confirmed } from "./approval-proof";
import type { Acknowledgment } from "./effects";
import { fingerprint } from "./revision";

type Calls = {
  writes: number;
  reads: number;
  verified?: number;
  total?: number;
};
type Args = [
  userId: string,
  kind: string,
  payload: unknown,
  actionId: string,
  binding: string,
  deadline: Date,
  calls?: Calls,
  current?: () => Promise<boolean>,
];
type Dispatch = {
  ordinal: number;
  item_hash: string;
  snapshot: string;
  verified: boolean;
};
const fail = (): never => {
  throw Error("Unconfirmed bulk change");
};
const unique = (items: string[]) => new Set(items).size === items.length;
const googleId = z.string().regex(/^[A-Za-z0-9_-]{1,192}$/);
const graphId = z.string().regex(/^[A-Za-z0-9+_/=-]{1,512}$/);
const category = z
  .string()
  .min(1)
  .max(128)
  .refine((s) => s.trim() === s && !/[,\p{Cc}\p{Cf}]/u.test(s));
const label = z
  .string()
  .regex(
    /^(?:Label_[A-Za-z0-9_-]{1,128}|INBOX|STARRED|UNREAD|IMPORTANT|CATEGORY_(?:PERSONAL|SOCIAL|PROMOTIONS|UPDATES|FORUMS))$/,
  );
const gmail = z.object({
  id: googleId,
  nextPageToken: z.never().optional(),
  messages: z
    .array(
      z.object({
        id: googleId,
        threadId: googleId,
        labelIds: z.array(googleId).max(256),
      }),
    )
    .min(1)
    .max(500),
});
const graph = z.object({
  "@odata.nextLink": z.never().optional(),
  value: z
    .array(
      z.object({
        id: graphId,
        conversationId: graphId,
        parentFolderId: graphId,
        categories: z.array(category).max(100),
        "@odata.etag": z.string().regex(/^(?:W\/)?"[A-Za-z0-9+_/.=-]{1,512}"$/),
      }),
    )
    .min(1)
    .max(20),
});

function command(kind: string, payload: unknown, outlook: boolean) {
  const p =
    kind === "bulk_label"
      ? bulkLabelSchema.strict().parse(payload)
      : {
          ...bulkArchiveSchema.strict().parse(payload),
          addLabels: [],
          removeLabels: ["INBOX"],
        };
  const add = p.addLabels ?? [],
    remove = p.removeLabels ?? [];
  const labels = [...add, ...remove];
  // M5 allows 36 connector attempts. Reserve one final verification on
  // recovery, and include folder lookup and per-thread planning for Outlook.
  if (
    p.threadIds.length > (outlook ? 11 : 17) ||
    !unique(p.threadIds) ||
    !labels.length ||
    labels.length > 32 ||
    !unique(outlook ? labels.map((s) => s.toLowerCase()) : labels)
  )
    fail();
  for (const id of p.threadIds) (outlook ? graphId : googleId).parse(id);
  for (const s of labels) (outlook ? category : label).parse(s);
  return { ids: p.threadIds, add, remove };
}

export function executeBulk(...args: Args) {
  return bulk(false, ...args);
}
export function reconcileBulk(...args: Args) {
  return bulk(true, ...args);
}

async function bulk(recover: boolean, ...args: Args): Promise<Acknowledgment> {
  const [userId, kind, payload, actionId, binding, deadline, calls, current] =
    args;
  const s = currentScope(),
    run = recover ? 2 : 1;
  if (
    s?.kind !== "effect" ||
    s.step !== actionId ||
    s.userId !== userId ||
    s.run !== String(run) ||
    s.account !== binding ||
    !s.version ||
    (kind !== "bulk_label" && kind !== "bulk_archive")
  )
    return fail();
  const { workspace, root: taskId, version } = s;
  const plugin = binding.startsWith("outlook · ") ? "outlook" : "gmail";
  const archive = kind === "bulk_archive";
  const path = OPERATION_PATH[kind];
  const expires = deadline.getTime();
  const checkTime = () => {
    if (!(expires > Date.now()) || s.signal?.aborted) fail();
  };
  let barrier = recover;
  const authorize = async (save?: {
    ordinal: number;
    phase: "dispatch" | "verified";
    snapshot: string;
    item: string;
  }) => {
    checkTime();
    if (
      (current && !(await current())) ||
      (await actionBinding(userId, kind, payload, workspace)) !== binding
    )
      fail();
    const result = await db.$transaction(async (tx) => {
      // Lock only local rows. Reconstruct the *original* queued version from
      // the immutable claim, then check the consumed transcript, grant lifetime
      // and dispatch seal. No provider request runs inside this transaction.
      const [seal] = await tx.$queryRaw<
        { operation: string; attempt: number; proof: string; claim: string }[]
      >`
        SELECT d.operation,d.attempt,d.evidence AS proof,c.evidence AS claim
        FROM assistant_tasks t JOIN pending_actions a ON a.task_id=t.id AND a.user_id=t.user_id
        JOIN assistant_effects d ON d.action_id=a.id AND d.task_id=t.id AND d.phase='dispatch'
        JOIN assistant_effects c ON c.action_id=d.action_id AND c.attempt=d.attempt
          AND c.phase='claimed' AND c.operation=d.operation
        WHERE t.id=${taskId} AND t.user_id=${userId} AND t.version=${version}
          AND t.workspace IS NOT DISTINCT FROM ${workspace}::text AND t.attempts=${run}
          AND t.kind='approval' AND t.state='verifying' AND NOT t.paused
          AND (${recover} OR t."leaseUntil">clock_timestamp())
          AND t."expiresAt">clock_timestamp() AND privacy_valid(t.user_id,t.workspace,t."createdAt")
          AND a.id=${actionId} AND a.kind=${kind} AND a.binding=${binding}
          AND a.status='executing' AND a.claimed_at IS NOT NULL AND a.resolved_at IS NULL
          AND a.channel='web' AND d.link_id IS NULL AND a.corsair_operation_path=${path}
          AND a.draft_payload=${JSON.stringify(payload)}::jsonb AND a.expires_at>clock_timestamp()
          AND EXISTS(SELECT FROM assistant_runs r WHERE r."taskId"=t.id AND r.attempt=t.attempts
            AND r.state='verifying' AND r."endedAt" IS NULL)
        FOR UPDATE OF t,a`;
      if (!seal) return fail();
      const task = await tx.assistantTask.findUniqueOrThrow({
        where: { id: taskId },
      });
      const action = await tx.pendingAction.findUniqueOrThrow({
        where: { id: actionId },
      });
      const original = version - run;
      if (
        seal.claim !== hash(original, task.scope) ||
        seal.operation !== fingerprint(action, workspace)
      )
        fail();
      const proof = await confirmed(tx, action, {
        ...task,
        version: original,
        state: "queued",
        attempts: 0,
      });
      if (!proof || seal.proof !== hash(seal.operation, proof.key)) fail();
      checkTime();
      if (save) {
        if (save.phase === "dispatch" && recover) fail();
        const n = await tx.$executeRaw`INSERT INTO assistant_bulk_receipts
          (action_id,attempt,ordinal,phase,operation,item_hash,snapshot)
          VALUES(${actionId},${seal.attempt},${save.ordinal},${save.phase},${seal.operation},${save.item},${save.snapshot})
          ON CONFLICT DO NOTHING`;
        if (n !== 1) return fail();
      }
      return seal.operation;
    });
    checkTime();
    return result;
  };
  try {
    const { ids, add, remove } = command(kind, payload, plugin === "outlook");
    const operation = await authorize();
    const prior = await db.$queryRaw<Dispatch[]>`
      SELECT d.ordinal,d.item_hash,d.snapshot,v.phase IS NOT NULL AS verified
      FROM assistant_bulk_receipts d LEFT JOIN assistant_bulk_receipts v
      ON v.action_id=d.action_id AND v.ordinal=d.ordinal AND v.item_hash=d.item_hash
      AND v.operation=d.operation AND v.snapshot=d.snapshot AND v.phase='verified'
      WHERE d.action_id=${actionId} AND d.operation=${operation} AND d.phase='dispatch'
      ORDER BY d.ordinal`;
    if (prior.length && !recover) {
      barrier = true;
      return fail();
    }
    if (calls) {
      calls.total = ids.length;
      calls.verified = 0;
    }
    // Pinned SDK methods may internally retry writes. Use the same scoped
    // OAuth tenant and provider admission but issue exactly one HTTP request
    // per ticket. No token or provider message is retained in the ledger.
    let token: string | undefined;
    const request = async (
      suffix: string,
      body?: object,
      save?: Parameters<typeof authorize>[0],
    ) => {
      if (body && (save?.phase !== "dispatch" || recover)) fail();
      const base =
        plugin === "gmail"
          ? "https://gmail.googleapis.com/gmail/v1/users/me/"
          : "https://graph.microsoft.com/v1.0/";
      return connector(
        plugin,
        body ? "write" : "verify",
        async () => {
          checkTime();
          if (calls) calls[body ? "writes" : "reads"]++;
          return readJson(
            await providerFetch(base + suffix, {
              method: body ? "POST" : "GET",
              redirect: "error",
              cache: "no-store",
              signal: AbortSignal.timeout(
                Math.min(7000, Math.max(1, expires - Date.now())),
              ),
              headers: {
                Authorization: "Bearer " + token,
                ...(body && { "Content-Type": "application/json" }),
                ...(plugin === "outlook" && { Prefer: 'IdType="ImmutableId"' }),
              },
              ...(body && { body: JSON.stringify(body) }),
            }),
          );
        },
        async () => {
          if (!token) {
            token =
              (await getTenant(userId)[plugin].keys.get_access_token()) ??
              undefined;
            if (!token) fail();
          }
          await authorize(save);
          if (save) barrier = true;
        },
      );
    };
    const graphRead = async (id: string) => {
      const params = new URLSearchParams({
        $filter: "conversationId eq '" + id + "'",
        $top: "20",
        $select: "id,conversationId,parentFolderId,categories",
      });
      const { value } = graph.parse(
        await request("me/messages?" + params.toString()),
      );
      if (
        value.some((m) => m.conversationId !== id) ||
        !unique(value.map((m) => m.id))
      )
        fail();
      return value.sort((a, b) => (a.id < b.id ? -1 : 1));
    };
    let folder: string | undefined;
    for (const [ordinal, id] of ids.entries()) {
      const item = hash(operation, id);
      const row = prior[ordinal];
      if (recover && (row?.item_hash !== item || row.ordinal !== ordinal))
        fail();
      if (!row?.verified) {
        let snapshot = row?.snapshot ?? item;
        let endpoint = "threads/" + id + "/modify?fields=id";
        let body: object | undefined;
        if (!recover && plugin === "gmail")
          body = { addLabelIds: add, removeLabelIds: remove };
        if (!recover && plugin === "outlook") {
          const rows = await graphRead(id);
          if (archive && !folder)
            folder = z
              .object({ id: graphId })
              .parse(await request("me/mailFolders/archive?$select=id")).id;
          const targets = rows.map((m) => [
            m.id,
            archive
              ? folder
              : [
                  ...new Set([
                    ...m.categories.filter((c) => !remove.includes(c)),
                    ...add,
                  ]),
                ].sort(),
          ]);
          snapshot = hash(item, targets);
          endpoint = "$batch";
          const requests = rows.flatMap((m, i) => {
            if (archive && m.parentFolderId === folder) return [];
            return [
              {
                id: String(i + 1),
                method: archive ? "POST" : "PATCH",
                url:
                  "/me/messages/" +
                  encodeURIComponent(m.id) +
                  (archive ? "/move" : "") +
                  "?$select=id",
                headers: {
                  "Content-Type": "application/json",
                  Prefer: 'IdType="ImmutableId"',
                  "If-Match": m["@odata.etag"],
                },
                body: archive
                  ? { destinationId: folder }
                  : { categories: targets[i]![1] },
              },
            ];
          });
          if (requests.length) body = { requests };
        }
        const proof = { ordinal, item, snapshot };
        if (!recover) {
          const save = { ...proof, phase: "dispatch" as const };
          if (body) {
            try {
              await request(endpoint, body, save);
            } catch (err) {
              // A failed response is not evidence of failure or success.
              // Only a durable item dispatch permits targeted reconciliation.
              if (!barrier || !(await dispatched(actionId, item))) throw err;
            }
          } else {
            await authorize(save);
            barrier = true;
          }
        }
        try {
          if (plugin === "gmail") {
            const thread = gmail.parse(
              await request(
                "threads/" +
                  id +
                  "?format=minimal&fields=id,messages(id,threadId,labelIds)",
              ),
            );
            if (
              thread.id !== id ||
              !unique(thread.messages.map((m) => m.id)) ||
              thread.messages.some(
                (m) =>
                  m.threadId !== id ||
                  !unique(m.labelIds) ||
                  m.labelIds.includes("TRASH") ||
                  m.labelIds.includes("SPAM") ||
                  !add.every((l) => m.labelIds.includes(l)) ||
                  remove.some((l) => m.labelIds.includes(l)),
              )
            )
              fail();
          } else {
            const rows = await graphRead(id);
            if (
              hash(
                item,
                rows.map((m) => [
                  m.id,
                  archive ? m.parentFolderId : m.categories.sort(),
                ]),
              ) !== snapshot
            )
              fail();
          }
          await authorize({ ...proof, phase: "verified" });
        } catch {
          // Dispatch remains authoritative even if this optional diagnostic
          // cannot commit. No requeue can turn an ambiguous item into a write.
          await db.$executeRaw`INSERT INTO assistant_bulk_receipts
            (action_id,attempt,ordinal,phase,operation,item_hash,snapshot)
            SELECT action_id,attempt,ordinal,'uncertain',operation,item_hash,snapshot
            FROM assistant_bulk_receipts d WHERE d.action_id=${actionId} AND d.item_hash=${item}
              AND d.phase='dispatch' AND NOT EXISTS (SELECT FROM assistant_bulk_receipts v
                WHERE v.action_id=d.action_id AND v.ordinal=d.ordinal AND v.phase='verified')
              AND EXISTS (SELECT FROM assistant_tasks WHERE id=${taskId} AND version=${version} AND state='verifying')
            ON CONFLICT DO NOTHING`;
          return fail();
        }
      }
      if (calls) calls.verified = ordinal + 1;
    }
    await authorize();
    return {
      verified: true,
      reference: hash(operation, "bulk", ids.length),
      summary:
        "Verified " +
        (archive ? "archive state" : "labels") +
        " for " +
        ids.length +
        " thread" +
        (ids.length === 1 ? "" : "s") +
        ".",
    };
  } catch {
    if (!barrier)
      throw new DispatchBlocked("Bulk change unavailable before dispatch");
    return fail();
  }
}

async function dispatched(actionId: string, item: string) {
  const [prior] = await db.$queryRaw<
    unknown[]
  >`SELECT 1 FROM assistant_bulk_receipts
    WHERE action_id=${actionId} AND item_hash=${item} AND phase='dispatch'`;
  return !!prior;
}
