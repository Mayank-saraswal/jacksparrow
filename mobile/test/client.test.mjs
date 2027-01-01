import test from "node:test";
import assert from "node:assert/strict";
import { origin, service } from "../src/client.ts";
import { renewals } from "../src/renewals.ts";
const base = "https://assistant.example.test";
const token = async () => "test";
const stream = (...parts) =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const part of parts) c.enqueue(part);
        c.close();
      },
    }),
    { headers: { "x-conversation-id": "conv" } },
  );

test("origin disallows paths, embedded credentials and insecure remote endpoints", () => {
  for (const uri of [
    "http://example.test",
    "https://example.test/dev",
    "https://a:b@example.test",
    "https://example.test?redirect=1",
  ])
    assert.throws(() => origin(uri));
  assert.equal(origin(base + "/"), base);
  assert.equal(origin("http://10.0.2.2:3000", true), "http://10.0.2.2:3000");
});
test("signed-out requests cannot use the network", async () => {
  let count = 0;
  const api = service(
    base,
    async () => null,
    async () => {
      count++;
      return new Response();
    },
  );
  await assert.rejects(api.chat({ text: "Hello" }, () => {}));
  await assert.rejects(api.load());
  await assert.rejects(api.reviewMail());
  await assert.rejects(
    api.setMailReview({ id: "sample", reviewed: true, version: 0 }),
  );
  assert.equal(count, 0);
});
test("split UTF-8 replies retain characters and one latest message", async () => {
  const text = "नमस्ते 👋";
  const bytes = new TextEncoder().encode(text);
  const api = service(base, token, async (url, opts) => {
    assert.equal(opts.headers.Authorization, "Bearer test");
    assert.equal(url, base + "/api/chat");
    assert.deepEqual(JSON.parse(opts.body).messages, [
      { role: "user", content: "Hello" },
    ]);
    return stream(bytes.slice(0, 1), bytes.slice(1, 7), bytes.slice(7));
  });
  let result = "";
  assert.equal(await api.chat({ text: "Hello" }, (s) => (result = s)), "conv");
  assert.equal(result, text);
});
test("failed and interrupted sends never replay themselves", async () => {
  for (const response of [
    new Response("denied", { status: 401 }),
    stream(),
    new Response(
      new ReadableStream({
        start(c) {
          c.error(Error("disconnect"));
        },
      }),
      { headers: { "x-conversation-id": "x" } },
    ),
  ]) {
    let count = 0;
    await assert.rejects(
      service(base, token, async () => {
        count++;
        return response;
      }).chat({ text: "Hi" }, () => {}),
    );
    assert.equal(count, 1);
  }
});
test("SSE only invalidates for assistant or reconnect frames", async () => {
  const bytes = new TextEncoder();
  const api = service(base, token, async () =>
    stream(
      ...[
        "data: ema",
        "il\n\ndata: ass",
        "istant\n\n",
        ": heartbeat\n\n",
        "data: refresh\n\n",
      ].map((p) => bytes.encode(p)),
    ),
  );
  let count = 0;
  await api.live(new AbortController().signal, () => count++);
  assert.equal(count, 2);
});
test("leap months, renewal timezone, pauses and expiry", () => {
  const task = {
    kind: "subscription",
    goal: "Sample",
    timeZone: "Asia/Kolkata",
    scope: { at: "2027-12-30T20:00:00Z", cents: 1234 },
    expiresAt: new Date("2028-04-01T00:00:00Z"),
    state: "waiting_for_event",
  };
  const rows = (month) =>
    renewals(
      [task, { ...task, paused: true }, { ...task, state: "canceled" }],
      month,
    ).map((r) => r.day);
  assert.deepEqual(rows(new Date(2027, 10, 1)), []);
  assert.deepEqual(rows(new Date(2028, 1, 1)), [29]);
  assert.deepEqual(rows(new Date(2028, 2, 1)), [31]);
  assert.deepEqual(rows(new Date(2028, 3, 1)), []);
});
test("chat forwards the reviewed revision once and accepts a stop signal", async () => {
  const controller = new AbortController();
  const api = service(base, token, async (_, opts) => {
    assert.equal(JSON.parse(opts.body).draftRef, "revision");
    assert.equal(JSON.parse(opts.body).messages[0].content, "haan bhej do");
    controller.abort();
    assert.equal(opts.signal.aborted, true);
    throw Error("stopped");
  });
  await assert.rejects(
    api.chat(
      {
        conversationId: "one",
        draftRef: "revision",
        text: "haan bhej do",
        signal: controller.signal,
      },
      () => {},
    ),
    /stopped/,
  );
});
test("keyed chat reconnects by authenticated cursor without reposting", async () => {
  const requestId = "11111111-1111-4111-8111-111111111111";
  let gets = 0,
    posts = 0;
  const api = service(base, token, async (url, opts) => {
    assert.equal(opts.headers.Authorization, "Bearer test");
    if (opts.method === "POST") {
      posts++;
      assert.equal(JSON.parse(opts.body).requestId, requestId);
      return new Response("Working", {
        status: 202,
        headers: { "x-turn-version": "2" },
      });
    }
    assert.equal(url, base + "/api/chat?requestId=" + requestId + "&after=2");
    return ++gets === 1
      ? new Response(null, { status: 304 })
      : stream(new TextEncoder().encode("Final"));
  });
  let result = "";
  assert.equal(
    await api.chat({ text: "Hi", requestId }, (s) => (result = s)),
    "conv",
  );
  assert.deepEqual([posts, gets, result], [1, 2, "Final"]);
});

test("capacity notices are fixed text and never replace an uncertain receipt", async () => {
  for (const [state, notice, message] of [
    ["failed", "busy", /service is busy/],
    ["failed", "budget", /usage limit/],
    ["review", "busy", /Could not confirm/],
    ["failed", "canary", /Could not confirm/],
  ]) {
    const api = service(base, token, async () => new Response("private-provider-canary", {
      status: 409,
      headers: { "x-turn-state": state, "x-turn-notice": notice },
    }));
    await assert.rejects(api.chat({ text: "Question" }, () => {}), message);
  }
});
