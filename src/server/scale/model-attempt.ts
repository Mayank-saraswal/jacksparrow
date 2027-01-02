import { contextDeclined } from "@/server/agent/compact";
import "server-only";
import { FAST_MODEL, REASONING_MODEL, usingGateway } from "@/server/models";
import { reserve, category, wait } from "./capacity";
import { currentScope } from "./scope";
import { TemporaryReadFailure } from "@/server/rate-limit";

// SDK retries are disabled. One slot per SDK generation step. Aggregate
// usage is a fallback only for a single call with no step callbacks.
export async function beginModel(
  model: string,
  signal: AbortSignal,
  child = "",
  before?: () => Promise<void>,
) {
  const s = currentScope();
  if (!s) throw Error("Missing model admission context");
  let finish: Awaited<ReturnType<typeof reserve>> | undefined;
  let index = 0;
  const start = async () => {
    signal.throwIfAborted();
    finish = await reserve(s, "model", s.root, {
      op: "generate",
      route: usingGateway ? "gateway" : "direct",
      model,
      signal,
      tier:
        model === FAST_MODEL
          ? "fast"
          : model === REASONING_MODEL
            ? "reasoning"
            : "custom",
      step: child + ":" + index,
    });
    try {
      signal.throwIfAborted();
      if (index === 0) await before?.();
      if (s.kind === "turn") await s.check?.();
      signal.throwIfAborted();
    } catch (error) {
      await finish?.(error, undefined, false);
      finish = undefined;
      throw error;
    }
  };
  const end = async (error?: unknown, usage?: unknown) => {
    const settle = finish;
    finish = undefined;
    await settle?.(error, usage, !contextDeclined(error));
  };
  await start();
  return {
    async next(n: number) {
      if (!n) return;
      if (n !== index + 1) throw Error("Invalid step sequence");
      await end();
      index = n;
      await start();
    },
    step: ({
      usage,
      finishReason,
    }: {
      usage: unknown;
      finishReason?: string;
    }) =>
      end(
        finishReason === "error" ? Error("Generation failed") : undefined,
        usage,
      ),
    close: (error?: unknown, usage?: unknown) =>
      end(error, index === 0 ? usage : undefined),
  };
}
export async function generateMetered<
  T extends { usage?: unknown; totalUsage?: unknown },
>(
  model: string,
  signal: AbortSignal,
  generate: (meter: Awaited<ReturnType<typeof beginModel>>) => PromiseLike<T>,
  child?: string,
  before?: () => Promise<void>,
) {
  const meter = await beginModel(model, signal, child, before);
  let stop: (() => void) | undefined;
  try {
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
    const response = await Promise.race([generate(meter), interrupted]);
    signal.throwIfAborted();
    await meter.close(undefined, response.totalUsage ?? response.usage);
    return response;
  } catch (e) {
    await meter.close(
      e ?? Error("Unavailable"),
      e && typeof e === "object" && "usage" in e ? e.usage : undefined,
    );
    if (["server", "quota", "timeout"].includes(category(e)))
      throw new TemporaryReadFailure(wait(e));
    throw e;
  } finally {
    if (stop) signal.removeEventListener("abort", stop);
  }
}
