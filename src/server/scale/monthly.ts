import "server-only";
import { env } from "@/env";
import { AdmissionDenied } from "./capacity";
import { currentScope } from "./scope";
import { admit, claim, decline, settle, suspend } from "./monthly-ledger";
import {
  type Contract,
  type Quote,
  receipt,
  keyInfo,
  quoteRequest,
  reviewContract,
  scopeSpend,
  validPeriod,
} from "./monthly-policy";

function deny(): never {
  throw new AdmissionDenied("budget");
}

function production() {
  const key = env.LITELLM_API_KEY;
  if (
    !key ||
    env.OPENAI_API_KEY ||
    process.env.OPENAI_API_KEY ||
    process.env.VERCEL !== "1" ||
    process.env.VERCEL_ENV !== "production" ||
    process.env.HEDWIGS_BUILD_STAGE !== "active" ||
    process.env.HEDWIGS_RELEASE_STAGE !== "active" ||
    process.env.HEDWIGS_DRAIN !== "0" ||
    process.env.HEDWIGS_PRODUCTION_READY !== "1" ||
    !process.env.HEDWIGS_BUILD_SHA ||
    process.env.HEDWIGS_BUILD_SHA !== process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.HEDWIGS_BUILD_SHA !== process.env.HEDWIGS_RELEASE_SHA
  )
    deny();
  const p = reviewContract(
    process.env.HEDWIGS_GATEWAY_CONTRACT ?? "",
    key,
    Date.now(),
  );
  if (!p) deny();
  return { p, key };
}

async function withReceipt(reply: Response, id: string, q: Quote, p: Contract) {
  const amount = reply.headers.get("x-litellm-response-cost");
  const invalid = async () => {
    await suspend(p).catch(() => undefined);
    return deny();
  };
  async function close(usage: unknown) {
    try {
      await settle(id, receipt(q, usage, amount));
    } catch {
      return invalid();
    }
  }
  if (reply.status !== 200 || reply.redirected || !reply.body || !amount)
    return invalid();
  if (q.kind !== "stream") {
    try {
      const data: unknown = await reply.clone().json();
      if (
        !data ||
        typeof data !== "object" ||
        !("model" in data) ||
        data.model !== q.model ||
        !("usage" in data)
      )
        return invalid();
      await close(data.usage);
      return reply;
    } catch {
      return invalid();
    }
  }

  // A tool delta can execute immediately inside the SDK. Keep tool streams
  // bounded and private until the full stream and charge agree.
  const buffered: Uint8Array[] = [];
  let size = 0;
  // Forward ordinary text incrementally, but never trust an intermediate usage delta,
  // partial line or successful HTTP status as final settlement.
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let tail = "",
    done = false,
    usage: unknown;
  function line(s: string) {
    s = s.trim();
    if (!s || s.startsWith(":")) return;
    if (done || !s.startsWith("data:")) deny();
    const raw = s.slice(5).trim();
    if (raw === "[DONE]") {
      done = true;
      return;
    }
    const part: unknown = JSON.parse(raw);
    if (
      !part ||
      typeof part !== "object" ||
      !("model" in part) ||
      part.model !== q.model ||
      "error" in part ||
      usage
    )
      deny();
    if (
      !q.toolStream &&
      "choices" in part &&
      (!Array.isArray(part.choices) ||
        part.choices.some(
          (x: unknown) =>
            x &&
            typeof x === "object" &&
            "delta" in x &&
            x.delta &&
            typeof x.delta === "object" &&
            ("tool_calls" in x.delta || "function_call" in x.delta),
        ))
    )
      deny();
    if ("usage" in part && part.usage != null) {
      if (
        !("choices" in part) ||
        !Array.isArray(part.choices) ||
        part.choices.length
      )
        deny();
      usage = part.usage;
    }
  }
  const stream = reply.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      async transform(chunk, controller) {
        try {
          const parts = (tail + decoder.decode(chunk, { stream: true })).split(
            "\n",
          );
          tail = parts.pop()!;
          if (tail.length > 1_048_576) deny();
          for (const part of parts) line(part);
          if (q.toolStream) {
            size += chunk.byteLength;
            if (size > 2_097_152) deny();
            buffered.push(chunk);
          } else controller.enqueue(chunk);
        } catch {
          return invalid();
        }
      },
      async flush(controller) {
        try {
          line(tail + decoder.decode());
          if (!done || !usage) deny();
        } catch {
          return invalid();
        }
        await close(usage);
        for (const chunk of buffered) controller.enqueue(chunk);
      },
    }),
  );
  return new Response(stream, { headers: reply.headers, status: reply.status });
}

export async function guardedFetch(
  url: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  try {
    const { p, key } = production();
    if (typeof url !== "string" && !(url instanceof URL)) deny();
    if (init?.method !== "POST" || typeof init.body !== "string") deny();
    const auth = "Bearer " + key;
    if (new Headers(init.headers).get("authorization") !== auth) deny();
    const target = String(url);
    const body = init.body;
    const q = quoteRequest(p, target, body);
    const scope = currentScope();
    const signal = AbortSignal.any([
      AbortSignal.timeout(60000),
      ...(init.signal ? [init.signal] : []),
      ...(scope?.signal ? [scope.signal] : []),
    ]);
    signal.throwIfAborted();
    const info = await fetch(keyInfo, {
      method: "GET",
      headers: { Authorization: auth },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    if (info.status !== 200 || info.redirected) deny();
    const spend = scopeSpend(p, await info.json());
    signal.throwIfAborted();
    const id = await admit(p, q, spend);
    try {
      await scope?.check?.();
      if (!validPeriod(p, Date.now()) || production().p.id !== p.id) deny();
      signal.throwIfAborted();
      await claim(id, p);
    } catch {
      // Conditional on never crossing the dispatch fence, even on a lost commit.
      await decline(id).catch(() => undefined);
      return deny();
    }
    signal.throwIfAborted();
    // Rebuild headers and body. The SDK cannot pass routing overrides or
    // side-channel headers through to the gateway.
    const reply = await fetch(target, {
      method: "POST",
      body: JSON.stringify(JSON.parse(body)),
      headers: { "content-type": "application/json", Authorization: auth },
      signal,
      redirect: "error",
      cache: "no-store",
    });
    return await withReceipt(reply, id, q, p);
  } catch {
    return deny();
  }
}
