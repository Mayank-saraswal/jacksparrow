import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyProtectedArtifact } from "../scripts/protected-artifact.mjs";

// Strings only. No DNS, HTTP transport, env, production identity or credentials.
const pin = Object.freeze({
  generatedAlias: "https://fictional-git-review-team.vercel.app",
  deploymentUrl: "https://fictional-k9m12dc33-team.vercel.app",
  deploymentId: "dpl_FixtureOnly",
  expectedSha: "a".repeat(40),
});
const hosts = ["generatedAlias", "deploymentUrl"];
const paths = [
  "/api/health",
  "/",
  "/dashboard",
  "/api/chat",
  "/api/inngest",
  "/api/webhooks/clerk",
];
const revision = "X-Hedwigs-Revision";
const other = "b".repeat(40);
const safeError = { message: "Protected artifact evidence rejected" };

function evidence(url, { access, method, redirect, cache, signal }) {
  assert.equal(method, "GET");
  assert.equal(redirect, "error");
  assert.equal(cache, "no-store");
  assert.equal(signal.aborted, false);
  const { origin, pathname } = new URL(url);
  const kind = hosts.find((name) => pin[name] === origin);
  assert.ok(kind && paths.includes(pathname));
  const platformDenied = access === "anonymous";
  const response = platformDenied
    ? new Response(null, { status: kind === "generatedAlias" ? 401 : 403 })
    : pathname === "/api/health"
      ? Response.json(
          { ok: true },
          {
            headers: {
              "Cache-Control": "no-store",
              [revision]: pin.expectedSha,
            },
          },
        )
      : Response.json(
          { ok: false, mode: "maintenance" },
          {
            status: 503,
            headers: { "Cache-Control": "no-store", "Retry-After": "300" },
          },
        );
  return {
    url,
    kind,
    sha: pin.expectedSha,
    deploymentId: pin.deploymentId,
    response,
    platformDenied,
  };
}

test("both independently attested hosts deny anonymous access before any operator health and maintenance checks", async () => {
  const calls = [];
  const receipt = await verifyProtectedArtifact(pin, (url, init) => {
    assert.deepEqual(Object.keys(init).sort(), [
      "access",
      "cache",
      "method",
      "redirect",
      "signal",
    ]);
    calls.push([init.access, url]);
    return evidence(url, init);
  });
  assert.deepEqual(
    calls,
    ["anonymous", "operator"].flatMap((access) =>
      paths.flatMap((path) => hosts.map((kind) => [access, pin[kind] + path])),
    ),
  );
  assert.deepEqual(receipt, {
    deploymentId: pin.deploymentId,
    revision: pin.expectedSha,
    checkedOrigins: 2,
    requests: 24,
    clerkVerified: false,
  });
});

for (const [label, bad] of Object.entries({
  missing: "",
  same: pin.generatedAlias,
  subdomain: "https://a.b.vercel.app",
  canonical: "https://www.hedwigs.site",
  wildcard: "https://*.vercel.app",
  root: "https://vercel.app",
  impostor: "https://example.vercel.app.invalid",
  http: "http://example.vercel.app",
  port: pin.deploymentUrl + ":443",
  path: pin.deploymentUrl + "/api/health",
  query: pin.deploymentUrl + "?test",
  fragment: pin.deploymentUrl + "#ref",
  encoded: "https://x%2ey.vercel.app",
  userinfo: "https://foreign.invalid@fictional.vercel.app",
  mixedCase: "https://Example.vercel.app",
  whitespace: pin.deploymentUrl + "\n",
})) {
  test("rejects URL before probing: " + label, async () => {
    let called = false;
    await assert.rejects(
      verifyProtectedArtifact({ ...pin, deploymentUrl: bad }, () => {
        called = true;
      }),
      safeError,
    );
    assert.equal(called, false);
  });
}
for (const [name, changes] of Object.entries({
  clerk: { clerkOrigin: pin.generatedAlias },
  alias: { generatedAlias: "https://clerk.hedwigs.site" },
  revision: { expectedSha: pin.expectedSha.slice(0, 7) },
  missingId: { deploymentId: "" },
})) {
  test("rejects invalid review pin " + name, async () => {
    let called = false;
    await assert.rejects(
      verifyProtectedArtifact({ ...pin, ...changes }, () => {
        called = true;
      }),
      safeError,
    );
    assert.equal(called, false);
  });
}

function rejectAt(name, kind, path, access, mutate) {
  test([kind, access, path, name].join(" "), async () => {
    let hit = false;
    await assert.rejects(
      verifyProtectedArtifact(pin, (url, init) => {
        const result = evidence(url, init);
        if (url === pin[kind] + path && init.access === access) {
          hit = true;
          mutate(result);
        }
        return result;
      }),
      safeError,
    );
    assert.equal(hit, true);
  });
}
for (const host of hosts) {
  for (const path of paths) {
    rejectAt("public response", host, path, "anonymous", (result) => {
      result.response = Response.json({ ok: true });
    });
  }
  for (const [reason, mutate] of Object.entries({
    "denial came from app": (r) => (r.platformDenied = false),
    "no platform attestation": (r) => delete r.platformDenied,
    "upstream error": (r) => (r.response = new Response(null, { status: 503 })),
    redirect: (r) =>
      (r.response = Response.redirect("https://example.invalid/")),
    "challenge redirect": (r) =>
      r.response.headers.set("location", "https://example.invalid/"),
    "unknown deployment": (r) =>
      (r.response = new Response(null, { status: 404 })),
    "transport error": () => {
      throw Error("fictional private diagnostic");
    },
  }))
    rejectAt(reason, host, "/api/health", "anonymous", mutate);

  for (const [reason, mutate] of Object.entries({
    "missing revision": (r) => r.response.headers.delete(revision),
    cached: (r) => r.response.headers.set("cache-control", "public, no-store"),
    "no cache header": (r) => r.response.headers.delete("cache-control"),
    "wrong header SHA": (r) => r.response.headers.set(revision, other),
    "different attested SHA": (r) => (r.sha = other),
    "missing attestation": (r) => delete r.sha,
    "switched artifact": (r) => (r.deploymentId = "dpl_Different"),
    "reversed role": (r) =>
      (r.kind = host === "generatedAlias" ? "deploymentUrl" : "generatedAlias"),
    "wrong URL": (r) => (r.url = "https://example.invalid/api/health"),
    "destination changed": (r) =>
      Object.defineProperty(r.response, "url", { value: pin[host] + "/" }),
    "followed redirect": (r) =>
      Object.defineProperty(r.response, "redirected", { value: true }),
    challenge: (r) => r.response.headers.set("content-type", "text/html"),
    "denied operator": (r) => (r.platformDenied = true),
    "schema failed": (r) =>
      (r.response = Response.json(
        { ok: false },
        { headers: r.response.headers },
      )),
    "unexpected fields": (r) =>
      (r.response = Response.json(
        { ok: true, extra: 1 },
        { headers: r.response.headers },
      )),
    "duplicate keys": (r) =>
      (r.response = new Response('{"ok":false,"ok":true}', {
        headers: r.response.headers,
      })),
    oversized: (r) =>
      (r.response = new Response("x".repeat(50000), {
        headers: r.response.headers,
      })),
  }))
    rejectAt(reason, host, "/api/health", "operator", mutate);

  rejectAt("wrong hold", host, "/dashboard", "operator", (r) => {
    r.response = Response.json(
      { ok: false, mode: "planner" },
      { status: 503, headers: r.response.headers },
    );
  });
  rejectAt("app reachable", host, "/api/chat", "operator", (r) => {
    r.response = Response.json({ ok: true }, { headers: r.response.headers });
  });
  rejectAt("registration allowed", host, "/api/inngest", "operator", (r) => {
    r.response = new Response(null, { status: 200 });
  });
  rejectAt(
    "alias drift late",
    host,
    "/api/webhooks/clerk",
    "operator",
    (r) => (r.sha = other),
  );
}

test("at most two checks, never overlap operator and anonymous access", async () => {
  let active = 0,
    peak = 0,
    denied = 0;
  await verifyProtectedArtifact(pin, async (url, init) => {
    if (init.access === "operator") assert.equal(denied, 12);
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setImmediate(resolve));
    if (init.access === "anonymous") denied++;
    active--;
    return evidence(url, init);
  });
  assert.equal(peak, 2);
  assert.equal(active, 0);
});

test("a failed peer aborts the other probe before any operator request", async () => {
  let aborted = false,
    calls = 0;
  await assert.rejects(
    verifyProtectedArtifact(pin, async (url, init) => {
      calls++;
      assert.equal(init.access, "anonymous");
      if (url.startsWith(pin.generatedAlias)) throw Error("unattested");
      return new Promise((_, reject) => {
        init.signal.addEventListener(
          "abort",
          () => {
            aborted = true;
            reject(Error("stopped"));
          },
          { once: true },
        );
      });
    }),
    safeError,
  );
  assert.equal(calls, 2);
  assert.equal(aborted, true);
});
