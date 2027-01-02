import { generateKeyPairSync, sign } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { verifyPush, type PushTrust } from "./pubsub";

vi.mock("server-only", () => ({}));

// Only ephemeral local test keys. No network, discovery endpoint or provider
// mocks are needed to exercise the actual signature and body parser.
const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const kid = "fixture-key-1";
const endpoint = "https://example.invalid/api/webhooks/gmail";
const trust: PushTrust = {
  endpoint,
  audience: "https://example.invalid/mail-ingress",
  subscription: "projects/sample-project/subscriptions/gmail-hints",
  email: "ingress@sample-project.iam.gserviceaccount.com",
  subject: "100000000000000000001",
  keys: { [kid]: publicKey },
};
const base = { alg: "RS256", typ: "JWT", kid };
const now = Math.floor(Date.now() / 1000);
const claims = {
  iss: "https://accounts.google.com",
  aud: trust.audience,
  email: trust.email,
  sub: trust.subject,
  azp: trust.subject,
  email_verified: true,
  iat: now - 60,
  exp: now + 3540,
};
const gmail = {
  emailAddress: "user@example.invalid",
  historyId: "18446744073709551615",
};
const message = {
  messageId: "2070443601311540",
  publishTime: new Date(1000 * now).toISOString(),
  data: Buffer.from(JSON.stringify(gmail)).toString("base64url"),
};
const raw = (data: unknown) =>
  typeof data === "string" ? data : JSON.stringify(data);
const body = (fields: object = {}) =>
  JSON.stringify({
    subscription: trust.subscription,
    message: { ...message, ...fields },
  });
function signBody(payload: string) {
  return (
    payload +
    "." +
    sign("RSA-SHA256", Buffer.from(payload), privateKey).toString("base64url")
  );
}
function jwt(c: unknown = claims, h: unknown = base) {
  return signBody(
    [h, c]
      .map((value) => Buffer.from(raw(value)).toString("base64url"))
      .join("."),
  );
}
const token = jwt();
const headers = {
  authorization: "Bearer " + token,
  "content-type": "application/json; charset=UTF-8",
};
function push(
  content: BodyInit = body(),
  authorization = headers.authorization,
  policy: PushTrust = trust,
) {
  return verifyPush(
    new Request(endpoint, {
      method: "POST",
      body: content,
      headers: { ...headers, authorization },
    }),
    policy,
  );
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("normalizes a signed wrapped Gmail hint, preserving the uint64 as a string and returning no token or claims", async () => {
  expect(await push()).toStrictEqual({
    ...gmail,
    subscription: trust.subscription,
    messageId: message.messageId,
    publishTime: new Date(message.publishTime),
  });
});

it("accepts matching aliases, padded base64 data and snake-case-only Pub/Sub metadata", async () => {
  const aliases = {
    message_id: message.messageId,
    publish_time: message.publishTime,
  };
  const data = Buffer.from(JSON.stringify(gmail)).toString("base64");
  const expected = await push();
  expect(expected).not.toBeNull();
  expect(await push(body({ ...aliases, data }))).toEqual(expected);
  expect(
    await push(
      JSON.stringify({
        subscription: trust.subscription,
        deliveryAttempt: 2,
        message: { ...aliases, data, attributes: {} },
      }),
    ),
  ).toEqual(expected);
});

it.each([
  { iss: "accounts.google.com" },
  { aud: endpoint },
  { aud: [trust.audience] },
  { sub: "123" },
  { email: "other@sample-project.iam.gserviceaccount.com" },
  { email_verified: "true" },
  { email_verified: false },
  { email_verified: undefined },
  { azp: "123" },
  { exp: now },
  { iat: now - 3601 },
  { iat: now + 30 },
  { iat: now - 61 },
  { iat: "0" },
  { nbf: now + 60 },
  { exp: now + 3541 },
])("rejects a signed identity or time mismatch %#", async (fields) => {
  expect(
    await push(body(), "Bearer " + jwt({ ...claims, ...fields })),
  ).toBeNull();
});

it.each([
  { alg: "none" },
  { alg: "HS256" },
  { typ: "JWE" },
  { kid: "unrecognized" },
  { kid: "toString" },
  { jku: "https://example.invalid/keys" },
  { crit: ["b64"], b64: false },
])("rejects unsupported JOSE metadata %#", async (fields) => {
  expect(
    await push(body(), "Bearer " + jwt(claims, { ...base, ...fields })),
  ).toBeNull();
});

it("rejects a private key, non-RSA key, inherited key and wrong signer", async () => {
  const alternate = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const other = generateKeyPairSync("ed25519");
  const inherited: PushTrust["keys"] = Object.create(
    trust.keys,
  ) as PushTrust["keys"];
  for (const keys of [
    { [kid]: privateKey },
    { [kid]: alternate.publicKey },
    { [kid]: other.publicKey },
    inherited,
  ]) {
    expect(
      await push(body(), headers.authorization, { ...trust, keys }),
    ).toBeNull();
  }
});

it("rejects bad credentials before consuming a request body", async () => {
  const [a, b, s] = token.split(".");
  for (const authorization of [
    "",
    "Basic " + token,
    headers.authorization + ", " + headers.authorization,
    "Bearer " + token + ".",
    "Bearer " +
      a +
      "." +
      b +
      "." +
      (s!.startsWith("A") ? "B" : "A") +
      s!.slice(1),
    "Bearer " + signBody(a + "=." + b),
    "Bearer " + token + "=",
    "Bearer " + "A".repeat(8192),
  ]) {
    const r = new Request(endpoint, {
      method: "POST",
      body: body(),
      headers: { ...headers, authorization },
    });
    expect(await verifyPush(r, trust)).toBeNull();
    expect(r.bodyUsed).toBe(false);
  }
});

it("rejects duplicate JSON members including escaped equivalents in each signed or wrapped layer", async () => {
  const duplicate = (v: object, key: string, value: string) =>
    JSON.stringify(v).replace(
      "{",
      '{"' + key + '":' + JSON.stringify(value) + ",",
    );
  for (const signed of [
    jwt(duplicate(claims, "au\\u0064", "other")),
    jwt(claims, duplicate(base, "kid", "other")),
  ]) {
    expect(await push(body(), "Bearer " + signed)).toBeNull();
  }
  expect(
    await push(body().replace("{", '{"subscription":"other",')),
  ).toBeNull();
  expect(
    await push(
      body().replace('"messageId":', '"message\\u0049d":"wrong","messageId":'),
    ),
  ).toBeNull();
  expect(
    await push(
      body({
        data: Buffer.from(duplicate(gmail, "historyId", "1")).toString(
          "base64url",
        ),
      }),
    ),
  ).toBeNull();
});

it.each([
  0,
  1,
  1.5,
  "",
  "0",
  "-1",
  "+1",
  "1e7",
  "00035",
  "3 ",
  "18446744073709551616",
  "999999999999999999999",
])(
  "requires an unsigned nonzero decimal string within uint64 bounds %#",
  async (historyId) => {
    const data = Buffer.from(JSON.stringify({ ...gmail, historyId })).toString(
      "base64url",
    );
    expect(await push(body({ data }))).toBeNull();
  },
);

it("rejects missing identifiers, conflicting aliases, stale publications and alternate routing data", async () => {
  const invalid = [
    { messageId: undefined },
    { message_id: "other" },
    { messageId: 123 },
    { messageId: "a/b" },
    { publish_time: "2021-01-01T00:00:00Z" },
    { publishTime: "invalid" },
    { publishTime: new Date((now + 60) * 1000).toISOString() },
    { publishTime: new Date((now - 32 * 86400) * 1000).toISOString() },
    { attributes: { tenantId: "other" } },
    { orderingKey: "other" },
    { data: undefined },
  ];
  for (const fields of invalid) expect(await push(body(fields))).toBeNull();
  const wrapper = { message, subscription: trust.subscription };
  for (const fields of [
    { subscription: trust.subscription + "-other" },
    { tenantId: "other" },
    { deliveryAttempt: "3" },
    { value: [] },
  ]) {
    expect(await push(JSON.stringify({ ...wrapper, ...fields }))).toBeNull();
  }
  for (const fields of [
    { emailAddress: "not an address" },
    { emailAddress: "a@example.invalid " },
    { tenantId: "other" },
    { messageId: "other" },
  ]) {
    expect(
      await push(
        body({
          data: Buffer.from(JSON.stringify({ ...gmail, ...fields })).toString(
            "base64",
          ),
        }),
      ),
    ).toBeNull();
  }
});

it("rejects noncanonical bytes, invalid UTF-8, unwrapped payloads and oversized data", async () => {
  const invalid = Buffer.from([0xff, 0xfe]);
  expect(await push(invalid)).toBeNull();
  expect(await push(JSON.stringify(gmail))).toBeNull();
  for (const data of [
    message.data + "===",
    " " + message.data,
    "-/+_",
    invalid.toString("base64"),
    "X".repeat(2049),
  ])
    expect(await push(body({ data }))).toBeNull();
  expect(await push(" ".repeat(16384) + body())).toBeNull();
});

it("requires an exact HTTPS POST endpoint and one supported representation", async () => {
  for (const url of [
    endpoint + "?tenant=other",
    endpoint + "?",
    endpoint + "/other",
    endpoint.replace("https:", "http:"),
  ]) {
    const request = new Request(url, { method: "POST", headers, body: body() });
    expect(await verifyPush(request, trust)).toBeNull();
    expect(await verifyPush(request, { ...trust, endpoint: url })).toEqual(
      url === endpoint + "/other"
        ? expect.objectContaining({ historyId: gmail.historyId })
        : null,
    );
  }
  const invalidHeaders: Record<string, string>[] = [
    { "content-type": "text/plain" },
    { "content-encoding": "gzip" },
    { "content-length": "4" },
    { "content-length": "99999" },
    { "x-slack-signature": "other" },
  ];
  for (const extra of invalidHeaders) {
    const request = new Request(endpoint, {
      method: "POST",
      headers: { ...headers, ...extra },
      body: body(),
    });
    expect(await verifyPush(request, trust)).toBeNull();
  }
  expect(
    await verifyPush(new Request(endpoint, { headers }), trust),
  ).toBeNull();
});

it("accepts a split UTF-8 stream and cancels an unbounded one before buffering it", async () => {
  const bytes = Buffer.from(body());
  for (const oversized of [false, true]) {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.subarray(0, 12));
        controller.enqueue(
          oversized ? Buffer.alloc(16384) : bytes.subarray(12),
        );
        if (!oversized) controller.close();
      },
      cancel,
    });
    const req = new Request(endpoint, {
      method: "POST",
      headers,
      body: stream,
      duplex: "half",
    } as RequestInit);
    const result = await verifyPush(req, trust);
    if (oversized) {
      expect(result).toBeNull();
      expect(cancel).toHaveBeenCalledOnce();
    } else expect(result?.historyId).toBe(gmail.historyId);
  }
});

it("does not trust a second subscription, sender attributes or a prototype member", async () => {
  const wrong = { ...trust, subscription: trust.subscription + "-other" };
  expect(await push(body(), headers.authorization, wrong)).toBeNull();
  expect(await push(body().replace("{", '{"__proto__":{},'))).toBeNull();
  expect(
    await push(body().replace('"message":{', '"message":{"constructor":{},')),
  ).toBeNull();
  expect(
    await push(
      body(),
      "Bearer " + jwt(JSON.stringify(claims).replace("{", '{"__proto__":{},')),
    ),
  ).toBeNull();
});

it("checks expiry again after streaming the body", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(now * 1000);
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      vi.setSystemTime(claims.exp * 1000);
      controller.enqueue(Buffer.from(body()));
      controller.close();
    },
  });
  const req = new Request(endpoint, {
    method: "POST",
    headers,
    body: stream,
    duplex: "half",
  } as RequestInit);
  expect(await verifyPush(req, trust)).toBeNull();
});

it.each(["NODE_ENV", "VERCEL", "RAILWAY_ENVIRONMENT"])(
  "refuses deployment activation via %s",
  async (name) => {
    vi.stubEnv(name, "production");
    expect(await push()).toBeNull();
  },
);
