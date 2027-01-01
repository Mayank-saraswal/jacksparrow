import { afterEach, expect, it, vi } from "vitest";
import * as Sentry from "@sentry/nextjs";
import { logger } from "@/server/logger";
import { captureException, captureMessage } from "./sentry";
import { pageOnCall } from "./pagerduty";

vi.mock("server-only", () => ({}));
const wire = vi.hoisted(() => ({
  messages: [] as string[],
  env: {
    SENTRY_DSN: "https://fixture@sentry.invalid/1",
    PAGERDUTY_ROUTING_KEY: "fixture",
  },
}));
vi.mock("@/env", () => ({ env: wire.env }));
// Keep the actual pinned Node client and envelope serializer. Replace only
// the transport executor, before any network activity.
vi.mock("@sentry/nextjs", async (load) => {
  const sdk = await load<typeof Sentry>();
  return {
    withScope: sdk.withScope,
    NodeClient: sdk.NodeClient,
    defaultStackParser: sdk.defaultStackParser,
    makeNodeTransport: (opts: Parameters<typeof sdk.makeNodeTransport>[0]) =>
      sdk.createTransport(opts, async ({ body }) => {
        wire.messages.push(
          typeof body === "string" ? body : new TextDecoder().decode(body),
        );
        return { statusCode: 200 };
      }),
  };
});
const canary =
  "CANARY: user@example.invalid https://private.invalid/?key=secret";
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  wire.messages.length = 0;
});

it("strips unreviewed tags and caller data from actual Sentry envelope bytes, even in a populated SDK scope", () => {
  Sentry.withScope((scope) => {
    scope.setUser({ id: canary });
    scope.setTag("tenant", canary);
    scope.setExtra("args", canary);
    scope.addBreadcrumb({ message: canary });
    scope.addAttachment({ filename: canary, data: canary });
    const tags = {
      fn: "fireflies-transcript-ready",
      payload: canary,
      session: canary,
    } as const;
    captureException(Error(canary), tags);
    captureException(Error(canary), { scope: "corsair-webhook.process" });
    captureMessage("corsair webhook unmatched", "warning");
    captureMessage(canary as never);
    captureException(Error(canary), { fn: canary as never });
    captureMessage("corsair webhook unmatched", canary as never);
  });
  const body = wire.messages.join("\n");
  expect(wire.messages).toHaveLength(3);
  expect(body).toContain("fireflies-transcript-ready");
  expect(body).toContain("corsair-webhook.process");
  expect(body).toContain("corsair webhook unmatched");
  expect(body).not.toMatch(
    /CANARY|private|secret|tenant|session|args|payload|attachment|event_id|sentry\.invalid|request|exception|trace|breadcrumbs|contexts|stacktrace/,
  );
});

it("emits only approved diagnostics and coarse HTTP classes, even with 10k distinct labels", () => {
  const out = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const fields = {
    status: 429,
    level: canary,
    msg: canary,
    ts: canary,
    userId: canary,
    raw: Error(canary),
    prompt: canary,
    toJSON: () => canary,
  };
  for (let i = 0; i < 10000; i++) logger.warn((canary + i) as never, fields);
  logger.warn("mem0.add failed", fields);
  logger.error("corsair webhook processing failed", {
    status: canary as never,
  });
  expect(out).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining('"statusClass":"4xx"'),
  );
  expect(err).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining("corsair webhook processing failed"),
  );
  expect(JSON.stringify([out.mock.calls, err.mock.calls])).not.toContain(
    "CANARY",
  );
  err.mockImplementation(() => {
    throw Error(canary);
  });
  expect(() => logger.error("pagerduty enqueue failed")).not.toThrow();
});

it("prevents arbitrary paging subjects and hides raw transport errors", async () => {
  const send = vi.fn(async (_url: string, _init: RequestInit) => {
    throw Error(canary);
  });
  vi.stubGlobal("fetch", send);
  const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
  await pageOnCall(canary as never);
  await pageOnCall(
    "fireflies-transcript-ready exhausted retries",
    canary as never,
  );
  await pageOnCall("fireflies-transcript-ready exhausted retries");
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]![1].redirect).toBe("error");
  expect(send.mock.calls[0]![1].body).toContain(
    "fireflies-transcript-ready exhausted retries",
  );
  expect(JSON.stringify([send.mock.calls, err.mock.calls])).not.toContain(
    "CANARY",
  );
  expect(err).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining("pagerduty enqueue failed"),
  );
});
