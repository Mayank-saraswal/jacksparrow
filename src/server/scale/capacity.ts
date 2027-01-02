import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { db } from "@/server/db";
import {
  retryAfterFromError,
  TemporaryReadFailure,
  isRateLimitError,
  responseStatus,
} from "@/server/rate-limit";
import type { Owner } from "./intent";
import { currentScope } from "./scope";
import { counters, quote } from "./usage";
import { providerAttempts } from "@/server/observability/provider-attempts";

import type { Provider } from "./pools";
type Options = {
  op?: "generate" | "embed" | "read" | "verify" | "write";
  route?: "direct" | "gateway";
  tier?: "fast" | "reasoning" | "custom" | "embedding";
  before?: () => Promise<void>;
  envelope?: number;
  model?: string;
  step?: string;
  account?: string;
  signal?: AbortSignal;
};
export class AdmissionDenied extends Error {
  constructor(readonly reason: "budget" | "revoked" | "expired") {
    super("Provider admission unavailable");
  }
}
export class Congested extends TemporaryReadFailure {}
export function category(error: unknown) {
  if (error === undefined) return "ok";
  if (isRateLimitError(error)) return "quota";
  if (error instanceof TemporaryReadFailure) return "temporary";
  if (error instanceof Error && error.name === "AbortError") return "aborted";
  if (error instanceof Error && error.name === "TimeoutError") return "timeout";
  const status = responseStatus(error) ?? 0;
  if (status === 401 || status === 403) return "access";
  return status >= 500 && status < 600 ? "server" : "error";
}
export function wait(error: unknown) {
  const requested =
    error instanceof TemporaryReadFailure
      ? error.retryAfterMs
      : (retryAfterFromError(error) ?? 0);
  return Math.min(
    86400000,
    Math.max(1000, requested) + Math.floor(Math.random() * 500),
  );
}
function opaque(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

export async function reserve(
  { userId, workspace }: Owner,
  provider: Provider,
  trace: string,
  options: Options = {},
) {
  if (process.env.HEDWIGS_DRAIN === "1") throw new Congested(60000);
  const scope = currentScope();
  if (scope && (scope.userId !== userId || scope.workspace !== workspace))
    throw new AdmissionDenied("revoked");
  scope?.signal?.throwIfAborted();
  options.signal?.throwIfAborted();
  const tenant = workspace ? "org:" + workspace : "user:" + userId;
  const id = randomUUID(),
    kind = scope?.kind ?? "adapter",
    source = scope?.root ?? trace;
  const root = opaque(kind + ":" + source),
    run = opaque(root + ":" + (scope?.run ?? scope?.version ?? 0));
  const ceiling =
    provider === "model"
      ? 131072
      : provider === "embedding"
        ? Math.max(16384, options.envelope ?? 0)
        : 0;
  if (ceiling > 1048576 || !Number.isSafeInteger(ceiling))
    throw new AdmissionDenied("budget");
  const price = quote(provider, options.model, options.route ?? "connector");
  const p = {
    id,
    actor: userId,
    org: workspace,
    provider,
    kind,
    source: kind === "adapter" ? undefined : scope?.root,
    version: scope?.version,
    attempt: kind === "memory" ? scope?.run : undefined,
    trace:
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        trace,
      )
        ? trace
        : root,
    root,
    run,
    step: opaque([run, scope?.step, options.step].join(":")),
    account: opaque(
      provider + ":" + (options.account ?? scope?.account ?? userId),
    ),
    op: options.op ?? "read",
    tier: options.tier,
    model: options.model
      ? opaque(options.route + ":" + options.model)
      : undefined,
    ceiling,
  };
  const operation = p.op === "generate" ? (p.tier ?? "custom") : p.op;
  const started = performance.now();
  const [result] = await db.$queryRaw<
    { delay: number }[]
  >`SELECT admit_attempt(${JSON.stringify(p)}::jsonb) AS delay`;
  const delay = result!.delay;
  if (delay > 0) {
    providerAttempts.record(
      operation,
      "congested",
      performance.now() - started,
    );
    throw new Congested(delay);
  }
  if (delay < 0) {
    const reason =
      delay === -1 ? "budget" : delay === -3 ? "expired" : "revoked";
    providerAttempts.record(operation, reason, performance.now() - started);
    throw new AdmissionDenied(reason);
  }
  let observed = false;
  return async (error?: unknown, raw?: unknown, sent = true) => {
    const outcome = sent ? category(error) : "skipped",
      transient = ["quota", "server", "timeout"].includes(outcome);
    const after = wait(error),
      u = counters(sent ? raw : undefined);
    const held = sent && ceiling ? (u.total ?? ceiling) : 0;
    const estimate = sent ? (price?.estimate(u) ?? null) : null;
    // Observe only the first local callback. This is neither settlement
    // evidence nor permission to retry. The durable CAS still decides.
    if (!observed) {
      observed = true;
      providerAttempts.record(
        operation,
        outcome,
        performance.now() - started,
        u,
        estimate,
      );
    }
    // CAS and breaker transition are one statement. A late success cannot
    // close a newer generation, and an interrupted probe reopens on expiry.
    await db.$executeRaw`WITH finished AS (
 UPDATE assistant_slots SET outcome=${outcome},ended_at=clock_timestamp(),sent=${sent},
 usage_report=${JSON.stringify(u)}::jsonb,held=${held}::int,rate_key=${price?.key ?? null},estimate_micros=${estimate}::bigint
 WHERE id=${id} AND ended_at IS NULL AND deadline>clock_timestamp() RETURNING generation,id)
 UPDATE assistant_capacity c SET failures=CASE WHEN ${transient} THEN failures+1 WHEN ${outcome}='ok' THEN 0 ELSE failures END,
 ready_at=CASE WHEN ${outcome}='quota' OR (${transient} AND failures>=2) OR (probe IS NOT NULL AND ${outcome}<>'ok')
 THEN greatest(CASE WHEN c.generation<>f.generation THEN c.ready_at END,
    clock_timestamp()+make_interval(secs=>greatest(${after}::int,30000)/1000.0)) ELSE NULL END,
 generation=c.generation+CASE WHEN probe IS NOT NULL OR ${outcome}='quota' OR (${transient} AND failures>=2) THEN 1 ELSE 0 END,
 probe=NULL, updated_at=clock_timestamp() FROM finished f WHERE c.provider=${provider} AND c.tenant=${tenant}
 AND ((c.generation=f.generation AND (probe IS NULL OR probe=f.id))
 OR (${outcome}='quota' AND c.ready_at>clock_timestamp() AND probe IS NULL))`;
  };
}

export async function boundedRead<T>(
  owner: Owner,
  provider: Provider,
  trace: string,
  read: (signal: AbortSignal, finishPage: () => Promise<void>) => Promise<T>,
  options: Options & {
    usage?: (value: T) => unknown;
    observedError?: () => unknown;
  } = {},
) {
  const scope = currentScope();
  const signal = AbortSignal.any([
    AbortSignal.timeout(75000),
    ...[scope?.signal, options.signal].filter((s): s is AbortSignal => !!s),
  ]);
  const finish = await reserve(owner, provider, trace, { ...options, signal });
  let error: unknown,
    usage: unknown,
    sent = false;
  let settlement: Promise<void> | undefined;
  const settle = () =>
    (settlement ??= finish(options.observedError?.() ?? error, usage, sent));
  let stop: (() => void) | undefined;
  try {
    await options.before?.();
    signal.throwIfAborted();
    const interrupted = new Promise<never>((_, reject) => {
      stop = () =>
        reject(
          signal.reason instanceof Error
            ? signal.reason
            : new DOMException("Stopped", "AbortError"),
        );
      signal.addEventListener("abort", stop, { once: true });
    });
    sent = true;
    const result = await Promise.race([read(signal, settle), interrupted]);
    signal.throwIfAborted();
    usage = options.usage?.(result);
    return result;
  } catch (e) {
    error = e ?? Error("Unavailable");
    if (
      options.op !== "write" &&
      ["quota", "server", "timeout"].includes(category(error))
    )
      throw new TemporaryReadFailure(wait(error));
    throw error;
  } finally {
    if (stop) signal.removeEventListener("abort", stop);
    await settle();
  }
}
export async function trimSlots() {
  await db.$executeRaw`UPDATE assistant_slots SET outcome='expired',ended_at=deadline WHERE id IN
 (SELECT id FROM assistant_slots WHERE ended_at IS NULL AND deadline<=now() ORDER BY deadline LIMIT 500 FOR UPDATE SKIP LOCKED) AND ended_at IS NULL`;
  await db.$executeRaw`DELETE FROM assistant_slots WHERE id IN (SELECT id FROM assistant_slots WHERE deadline<now()-interval '7 days' LIMIT 500)`;
  await db.$executeRaw`DELETE FROM assistant_capacity WHERE (provider,tenant) IN (SELECT provider,tenant FROM assistant_capacity WHERE updated_at<now()-interval '7 days' LIMIT 200) AND updated_at<now()-interval '7 days'`;
}
