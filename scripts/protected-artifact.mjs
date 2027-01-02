// Offline acceptance logic. No transport, credentials or deployment actions.
// Both verify and active builds must serve maintenance on noncanonical hosts.
const health = "/api/health";
const paths = [
  health,
  "/",
  "/dashboard",
  "/api/chat",
  "/api/inngest",
  "/api/webhooks/clerk",
];
const origin = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/;
const valid = (value, pattern) =>
  typeof value === "string" && pattern.test(value);
const deny = () => {
  throw Error("Protected artifact evidence rejected");
};

// Compare only the tiny canonical responses emitted by health/route.ts and
// middleware.ts. Stop at the first unexpected byte, including duplicate keys.
async function exactBody(response, value) {
  if (
    !/^application\/json(?:;\s*charset=utf-8)?$/i.test(
      response.headers.get("content-type") ?? "",
    )
  )
    deny();
  const reader = response.body?.getReader();
  if (!reader) deny();
  const expected = new TextEncoder().encode(JSON.stringify(value));
  let index = 0;
  try {
    for (;;) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      for (const byte of chunk) if (expected[index++] !== byte) deny();
    }
    if (index !== expected.length) deny();
  } finally {
    reader.releaseLock();
  }
}

async function check(probe, url, access, kind, pin, path, signal) {
  // A trusted probe independently resolves the effective deployment behind
  // this exact request. Do not infer a platform denial from HTTP status or
  // a deployment identity from a hostname or application header alone.
  const evidence = await probe(
    url,
    Object.freeze({
      method: "GET",
      cache: "no-store",
      redirect: "error",
      access,
      signal,
    }),
  );
  const reply = evidence.response;
  try {
    if (
      evidence.url !== url ||
      evidence.kind !== kind ||
      evidence.deploymentId !== pin.deploymentId ||
      evidence.sha !== pin.expectedSha ||
      !(reply instanceof Response) ||
      reply.redirected ||
      (reply.url && reply.url !== url) ||
      reply.headers.has("location") ||
      reply.headers.has("refresh")
    )
      deny();
    if (access === "anonymous") {
      if (
        evidence.platformDenied !== true ||
        ![401, 403].includes(reply.status)
      )
        deny();
      return;
    }
    if (
      evidence.platformDenied !== false ||
      reply.headers.get("cache-control")?.toLowerCase() !== "no-store"
    )
      deny();
    if (path === health) {
      if (
        reply.status !== 200 ||
        reply.headers.get("x-hedwigs-revision") !== pin.expectedSha
      )
        deny();
      await exactBody(reply, { ok: true });
    } else {
      if (reply.status !== 503 || reply.headers.get("retry-after") !== "300")
        deny();
      await exactBody(reply, { ok: false, mode: "maintenance" });
    }
  } finally {
    if (reply instanceof Response) void reply.body?.cancel().catch(() => {});
  }
}

/**
 * The reviewer supplies two distinct, exact HTTPS origins and trusted pins.
 * probe(url, {access, method, cache, redirect, signal}) supplies a Response,
 * effective url, kind ("generatedAlias" or "deploymentUrl"), deploymentId,
 * sha and independently verified platformDenied for each request. Operator
 * means deployment protection access only. Neither host can attest Clerk.
 */
export async function verifyProtectedArtifact(candidate, probe) {
  const controller = new AbortController();
  let timer;
  try {
    const pin = Object.freeze({ ...candidate });
    if (
      Object.keys(pin).sort().join(",") !==
        "deploymentId,deploymentUrl,expectedSha,generatedAlias" ||
      !valid(pin.expectedSha, /^[0-9a-f]{40}$/) ||
      !valid(pin.deploymentId, /^dpl_[a-zA-Z0-9]{1,64}$/) ||
      !valid(pin.generatedAlias, origin) ||
      !valid(pin.deploymentUrl, origin) ||
      pin.generatedAlias === pin.deploymentUrl ||
      typeof probe !== "function"
    )
      deny();
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(Error("Probe expired"));
      }, 30_000);
    });
    // One outstanding probe per host. Complete both anonymous sweeps before
    // sending any operator probe, then require both health checks before the
    // maintenance sweep. A failed peer aborts the pair, never a partial pass.
    const hosts = ["generatedAlias", "deploymentUrl"];
    for (const access of ["anonymous", "operator"])
      for (const path of paths)
        await Promise.race([
          Promise.all(
            hosts.map((kind) =>
              check(
                probe,
                pin[kind] + path,
                access,
                kind,
                pin,
                path,
                controller.signal,
              ),
            ),
          ),
          timeout,
        ]);
    return Object.freeze({
      revision: pin.expectedSha,
      deploymentId: pin.deploymentId,
      checkedOrigins: 2,
      requests: 4 * paths.length,
      clerkVerified: false,
    });
  } catch {
    // Never include URLs, denial/challenge bodies, headers or probe errors.
    return deny();
  } finally {
    controller.abort();
    clearTimeout(timer);
    controller.abort();
  }
}
