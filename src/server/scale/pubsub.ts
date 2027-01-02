import "server-only";
import { constants, KeyObject, verify } from "node:crypto";
import { z } from "zod";
import { record } from "@/server/agent/source-record";

// Offline contract for ONE trusted push registration. The caller pins the
// endpoint, issuer credentials and public keys independently of the request.
// Never resolve a key URL, tenant, Google account or cursor in this adapter.
export type PushTrust = Readonly<{
  endpoint: string;
  audience: string;
  subscription: string;
  email: string;
  subject: string;
  keys: Readonly<Record<string, KeyObject>>;
}>;

export type PushHint = Readonly<{
  subscription: string;
  messageId: string;
  publishTime: Date;
  emailAddress: string;
  historyId: string;
}>;

const maxBytes = 16 * 1024;
const header = z.strictObject({
  alg: z.literal("RS256"),
  typ: z.literal("JWT"),
  kid: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
});
const claims = z.strictObject({
  iss: z.literal("https://accounts.google.com"),
  aud: z.string().regex(/^[!-~]{1,512}$/),
  email: z.email().max(254).endsWith(".gserviceaccount.com"),
  email_verified: z.literal(true),
  sub: z.string().regex(/^[1-9]\d{0,39}$/),
  azp: z.string().optional(),
  iat: z.int().positive(),
  exp: z.int().positive(),
  nbf: z.int().positive().optional(),
});
const id = z.string().regex(/^[A-Za-z0-9_-]{1,192}$/);
const utc = z.iso
  .datetime()
  .max(30)
  .regex(/T\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/);
const wrapper = z.strictObject({
  subscription: z
    .string()
    .regex(
      /^projects\/[a-z0-9][a-z0-9-]{0,62}\/subscriptions\/[A-Za-z][A-Za-z0-9._~-]{2,254}$/,
    ),
  deliveryAttempt: z.int32().nonnegative().optional(),
  message: z.strictObject({
    data: z.string().min(1).max(2048),
    messageId: id.optional(),
    message_id: id.optional(),
    publishTime: utc.optional(),
    publish_time: utc.optional(),
    // Gmail has no routing attributes or ordering key in this profile.
    attributes: z.strictObject({}).optional(),
    orderingKey: z.literal("").optional(),
  }),
});
const notification = z.strictObject({
  emailAddress: z.email().max(254),
  historyId: z
    .string()
    .regex(/^[1-9]\d{0,19}$/)
    .refine((s) => BigInt(s) <= 18446744073709551615n),
});

// This profile contains no arrays, dynamic maps or prototype names. Reject
// them before schema parsing, which can silently discard an own __proto__.
function ordinary(value: unknown, depth: number): boolean {
  if (!value || typeof value !== "object") return true;
  if (!depth || Array.isArray(value)) return false;
  return Object.entries(value as Record<string, unknown>).every(
    ([key, item]) =>
      !Object.hasOwn(Object.prototype, key) &&
      key !== "prototype" &&
      ordinary(item, depth - 1),
  );
}

function json(bytes: Uint8Array) {
  // Fatal decoding, no BOM stripping. record rejects duplicate names,
  // including a duplicate hidden under a JSON escape.
  const data = record(
    new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
  );
  return ordinary(data, 3) ? data : undefined;
}

function decode(value: string, data = false) {
  // Node's decoder also accepts whitespace, mixed alphabets and discarded
  // bits. Require a round trip. JWS is unpadded base64url; Pub/Sub wraps
  // base64 while Gmail documents base64url (possibly padded).
  const bytes = Buffer.from(value, "base64url");
  if (bytes.toString("base64url") === value) return bytes;
  if (data) {
    const base64 = bytes.toString("base64");
    if (
      value === base64 ||
      value === base64.replace(/=+$/, "") ||
      value === base64.replaceAll("+", "-").replaceAll("/", "_")
    )
      return bytes;
  }
  throw Error("Invalid encoding");
}

function authorize(auth: string | null, trust: PushTrust) {
  if (!auth || auth.length > 8192 || !auth.startsWith("Bearer ")) return;
  const parts = auth.slice(7).split(".");
  const [head, body, proof] = parts;
  if (!head || !body || !proof || parts.length !== 3 || head.length > 512)
    return;
  const { kid } = header.parse(json(decode(head)));
  if (!Object.hasOwn(trust.keys, kid)) return;
  const key = trust.keys[kid];
  if (
    !(key instanceof KeyObject) ||
    key.type !== "public" ||
    key.asymmetricKeyType !== "rsa"
  )
    return;
  const bits = key.asymmetricKeyDetails?.modulusLength;
  if (!bits || bits < 2048 || bits > 4096) return;
  const signature = decode(proof);
  if (
    signature.length !== Math.ceil(bits / 8) ||
    !verify(
      "RSA-SHA256",
      Buffer.from(head + "." + body),
      { key, padding: constants.RSA_PKCS1_PADDING },
      signature,
    )
  )
    return;
  const c = claims.parse(json(decode(body)));
  const now = Math.floor(Date.now() / 1000);
  if (
    c.aud !== trust.audience ||
    c.email !== trust.email ||
    c.sub !== trust.subject ||
    (c.azp !== undefined && c.azp !== c.sub) ||
    c.iat > now ||
    c.exp <= now ||
    c.exp - c.iat > 3600 ||
    (c.nbf !== undefined && c.nbf > now)
  )
    return;
  return c.exp;
}

async function read(request: Request) {
  const n = request.headers.get("content-length");
  if (n !== null && (!/^[1-9]\d{0,4}$/.test(n) || Number(n) > maxBytes)) return;
  const reader = request.body?.getReader();
  if (!reader) return;
  // Limit both bytes and time, even for chunked bodies or missing length.
  const bytes = Buffer.alloc(maxBytes);
  let size = 0;
  let complete = false;
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  const deadline = AbortSignal.any([AbortSignal.timeout(2500), request.signal]);
  deadline.addEventListener("abort", cancel, { once: true });
  try {
    while (!deadline.aborted) {
      const { done, value } = await reader.read();
      if (done) {
        complete = true;
        if (deadline.aborted || !size || (n !== null && Number(n) !== size))
          return;
        return json(bytes.subarray(0, size));
      }
      if (!value.byteLength || size + value.byteLength > maxBytes) return;
      bytes.set(value, size);
      size += value.byteLength;
    }
  } finally {
    deadline.removeEventListener("abort", cancel);
    if (!complete) cancel();
    reader.releaseLock();
  }
}

// A valid Google OIDC token authenticates the delivery identity, not a
// cryptographic binding to the body. Use this only to wake a permitted,
// account-bound history read. Never advance state from this hint alone.
export async function verifyPush(
  request: Request,
  trust: PushTrust,
): Promise<PushHint | null> {
  try {
    if (
      process.env.NODE_ENV !== "test" ||
      process.env.VERCEL ||
      process.env.RAILWAY_ENVIRONMENT ||
      request.method !== "POST" ||
      request.signal.aborted ||
      request.url !== trust.endpoint ||
      /[?#]/.test(request.url)
    )
      return null;
    const url = new URL(request.url);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
        request.headers.get("content-type") ?? "",
      ) ||
      [
        "content-encoding",
        "x-slack-signature",
        "x-goog-channel-id",
        "x-goog-resource-id",
        "x-github-event",
        "x-hub-signature-256",
      ].some((k) => request.headers.has(k))
    )
      return null;
    const expires = authorize(request.headers.get("authorization"), trust);
    if (!expires) return null;
    const { message: m, subscription } = wrapper.parse(await read(request));
    const messageId = m.messageId ?? m.message_id;
    const time = m.publishTime ?? m.publish_time;
    if (
      subscription !== trust.subscription ||
      !messageId ||
      !time ||
      (m.message_id !== undefined && m.message_id !== messageId) ||
      (m.publish_time !== undefined && m.publish_time !== time)
    )
      return null;
    const publishTime = new Date(time);
    const now = Date.now();
    if (
      !Number.isFinite(+publishTime) ||
      +publishTime > now + 5000 ||
      now - +publishTime > 31 * 86400000 ||
      request.signal.aborted ||
      now >= expires * 1000
    )
      return null;
    const data = notification.parse(json(decode(m.data, true)));
    return { subscription, messageId, publishTime, ...data };
  } catch {
    // No bearer, claims, mailbox, raw notification or validation details in logs.
    return null;
  }
}
