import { verifyJwt } from "@clerk/backend/jwt";
import { instanceHash, hash, requireCheck } from "./policy.mjs";

// No URL, target, key version or callback comes from a browser field.
async function read(ctx, path, signal) {
  const r = await fetch("https://api.clerk.com/v1/" + path, {
    method: "GET",
    headers: { Authorization: "Bearer " + ctx.sk, Accept: "application/json" },
    cache: "no-store",
    redirect: "error",
    signal,
  });
  requireCheck(
    r.status === 200 &&
      !r.redirected &&
      /^application\/json(?:;|$)/i.test(r.headers.get("content-type") ?? ""),
  );
  const bytes = [];
  let size = 0;
  for await (const chunk of r.body) {
    size += chunk.length;
    requireCheck(size <= 65536);
    bytes.push(chunk);
  }
  return JSON.parse(Buffer.concat(bytes).toString("utf8"));
}

export async function checkInstance(ctx, signal) {
  const instance = await read(ctx, "instance", signal);
  requireCheck(
    hash(instance.id) === instanceHash &&
      instance.environment_type === "production" &&
      (!instance.allowed_origins?.length ||
        instance.allowed_origins.includes(ctx.origin)),
  );
}

export async function authenticate(ctx, authorization, signal) {
  requireCheck(
    typeof authorization === "string" &&
      authorization.length <= 4096 &&
      /^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(
        authorization,
      ),
  );
  const token = authorization.slice(7);
  const hdr = JSON.parse(
    Buffer.from(token.split(".")[0], "base64url").toString("utf8"),
  );
  requireCheck(
    hdr.alg === "RS256" &&
      hdr.typ === "JWT" &&
      typeof hdr.kid === "string" &&
      /^[\w-]{1,100}$/.test(hdr.kid) &&
      !["jwk", "jku", "x5u", "crit"].some((k) => Object.hasOwn(hdr, k)),
  );
  const [_, set] = await Promise.all([
    checkInstance(ctx, signal),
    read(ctx, "jwks", signal),
  ]);
  const found = set.keys.filter(
    (k) =>
      k.kid === hdr.kid &&
      k.kty === "RSA" &&
      (!k.use || k.use === "sig") &&
      (!k.alg || k.alg === "RS256"),
  );
  requireCheck(found.length === 1);
  const v = await verifyJwt(token, {
    key: found[0],
    authorizedParties: [ctx.origin],
    clockSkewInMs: 0,
  });
  const now = Math.floor(Date.now() / 1000);
  requireCheck(
    v.iss === ctx.p.issuer &&
      v.azp === ctx.origin &&
      v.v === 2 &&
      /^sess_[a-zA-Z0-9]{5,80}$/.test(v.sid) &&
      /^user_[a-zA-Z0-9]{5,80}$/.test(v.sub) &&
      hash(v.iss + "\n" + v.sub) === ctx.p.owner &&
      !v.act &&
      !v.o &&
      !v.org_id &&
      !v.org_slug &&
      !v.aud &&
      (!v.sts || v.sts === "active") &&
      [v.exp, v.nbf, v.iat].every(Number.isSafeInteger) &&
      v.iat <= now &&
      v.nbf <= now &&
      v.exp > now &&
      v.exp - v.iat > 0 &&
      v.exp - v.iat <= 120,
  );
  const session = await read(ctx, "sessions/" + v.sid, signal);
  requireCheck(
    session.id === v.sid &&
      session.user_id === v.sub &&
      session.status === "active" &&
      !session.actor &&
      !session.last_active_organization_id &&
      Number.isSafeInteger(session.expire_at) &&
      session.expire_at > Date.now() &&
      v.exp * 1000 > Date.now(),
  );
  return {
    owner: hash(v.iss + "\n" + v.sub),
    deadline: Math.min(v.exp * 1000, session.expire_at),
  };
}
