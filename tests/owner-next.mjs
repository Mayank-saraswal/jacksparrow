import { createServer as secureServer } from "node:https";
import { X509Certificate, createHash } from "node:crypto";
// Single-use fixture. Start only via the isolated runner with a fresh private DB.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync as read } from "node:fs";
import { generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { createServer, request as http } from "node:http";
import dns from "node:dns";
import tls from "node:tls";
import { join, resolve } from "node:path";
import Client from "pg/lib/client.js";
import { chromium } from "playwright";
import { once } from "node:events";

import next from "next";
import { hash, instanceHash, settings } from "../src/owner/policy.mjs";
import { readdirSync } from "node:fs";
const dir = resolve(process.argv[2]),
  path = join(dir, "browser");
const env = JSON.parse(read(join(dir, "fixture.json"), "utf8"));
const instance = process.env.OFFLINE_INSTANCE;
assert(hash(instance) === instanceHash);
const original = { ...process.env };
const { p, db, origin } = settings(env);
assert.equal(p.revision, process.argv[3]);
const branch = "br-blue-forest-bscnn9u7",
  host = new URL(origin).host;
const password = db.password,
  user = "user_FictionalTester14";
assert.equal(p.owner, hash(p.issuer + "\n" + user));
assert.equal(db.user, "hedwigs_owner");
for (const root of [".next/static", ".next/server"]) {
  for (const f of readdirSync(root, { recursive: true }).filter((x) =>
    /\.(?:js|json)$/.test(x),
  )) {
    const b = read(join(root, f));
    for (const v of [
      password,
      env.CLERK_SECRET_KEY,
      ...Object.values(env).filter((x) => x.startsWith("canary-")),
    ])
      assert(!b.includes(v), "Secret in " + f);
  }
}
const socket = join(dir, "socket");
const admin = new Client({
  host: socket,
  user: "fixture",
  database: "hedwigs",
  port: 5432,
});
await admin.connect();
const scalar = async (q, a) => (await admin.query(q, a)).rows[0]?.x;
assert.equal(
  await scalar("select current_setting('data_directory') as x"),
  join(dir, "data"),
);

const psql = (name, args) =>
  execFileSync(process.execPath, ["scripts/owner-room.mjs", name], {
    stdio: "pipe",
    env: {
      ...original,
      DIRECT_URL:
        "postgresql://hedwigs_owner:" + password + "@127.0.0.1:5432/hedwigs",
      HEDWIGS_BOOTSTRAP_BRANCH: args.branch ?? branch,
      HEDWIGS_TEST_OWNER_SHA256: args.owner,
    },
  });
await admin.query(
  "create role hedwigs_owner login password '" +
    password +
    "';grant usage on schema public to hedwigs_owner;grant select on public.privacy_erasure,public._prisma_migrations to hedwigs_owner;grant select,insert,update on public.users,public.chat_conversations to hedwigs_owner;grant select,insert,delete on public.chat_messages to hedwigs_owner",
);
const snapshot = async () => [
  Number(
    await scalar(
      "select split_part(summary,':',2) as x from public.chat_conversations where id=$1",
      ["test-chat:" + p.owner],
    ),
  ),
  (
    await admin.query(
      "select role,content from public.chat_messages order by id",
    )
  ).rows,
];
const sid = "sess_OwnerFake14";
const key = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = (k) => ({
  ...k.publicKey.export({ format: "jwk" }),
  kid: "local14",
  alg: "RS256",
  use: "sig",
});
const enc = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
function jwt(changes = {}, pair = key) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: p.issuer,
    v: 2,
    sub: user,
    sid,
    azp: origin,
    exp: now + 60,
    nbf: now - 5,
    iat: now - 1,
    ...changes,
  };
  const input =
    enc({ alg: "RS256", typ: "JWT", kid: "local14" }) + "." + enc(claims);
  return (
    input +
    "." +
    sign("RSA-SHA256", Buffer.from(input), pair.privateKey).toString(
      "base64url",
    )
  );
}
let api = {},
  reads = 0,
  lookups = 0,
  unexpected = 0;
const native = dns.lookup;
dns.lookup = (name, options, cb) => {
  if (name === "127.0.0.1") return native(name, options, cb);
  if (name !== db.host) {
    unexpected++;
    throw Error("No network");
  }
  lookups++;
  return native("127.0.0.1", options, cb);
};
tls.setDefaultCACertificates([read(join(dir, "service.crt"), "utf8")]);
globalThis.fetch = async (url, opts) => {
  reads++;
  if (
    opts.method !== "GET" ||
    opts.redirect !== "error" ||
    opts.headers.Authorization !== "Bearer " + env.CLERK_SECRET_KEY
  ) {
    unexpected++;
    throw Error("Refused");
  }
  const respond = (body) => Response.json(body);
  if (api.offline) throw Error("Synthetic disconnect");
  if (url === "https://api.clerk.com/v1/instance")
    return respond({
      id: instance,
      environment_type: "production",
      ...api.instance,
    });
  if (url === "https://api.clerk.com/v1/jwks")
    return respond({ keys: [jwk(api.key ?? key)] });
  if (url === "https://api.clerk.com/v1/sessions/" + sid) {
    if (api.redirect) return new Response(null, { status: 302 });
    return respond({
      id: sid,
      user_id: user,
      status: "active",
      expire_at: Date.now() + 200000,
      ...api.session,
    });
  }
  unexpected++;
  throw Error("Unexpected destination");
};

Object.assign(process.env, env);
const app = next({
  dev: false,
  dir: process.cwd(),
  hostname: "127.0.0.1",
  port: 0,
});
await app.prepare();
const server = createServer(app.getRequestHandler());
server.listen(0, "127.0.0.1");
await once(server, "listening");
const port = server.address().port;
function send(op = { op: "read" }, opt = {}) {
  const raw =
    op === null ? "" : typeof op === "string" ? op : JSON.stringify(op);
  return new Promise((ok, err) => {
    const req = http(
      {
        hostname: "127.0.0.1",
        port,
        path: opt.path ?? (op === null ? "/" : "/api/chat"),
        method: opt.method ?? (op === null ? "GET" : "POST"),
        headers: {
          host,
          "x-forwarded-proto": "https",
          "x-forwarded-host": host,
          ...(op === null
            ? {}
            : {
                origin,
                "sec-fetch-site": "same-origin",
                "content-type": "application/json",
                "content-length": Buffer.byteLength(raw),
                authorization: "Bearer " + (opt.token ?? jwt()),
              }),
          ...opt.headers,
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (x) => (text += x));
        res.on("end", () => {
          if (!opt.path && res.statusCode === 200)
            assert.match(res.headers["cache-control"], /no-store/);
          assert(
            !text.includes(env.CLERK_SECRET_KEY) && !text.includes(password),
          );
          ok({ code: res.statusCode, text, headers: res.headers });
        });
      },
    );
    req.on("error", err);
    req.end(raw);
  });
}
const expect = async (status, ...args) => {
  const res = await send(...args);
  assert.equal(res.code, status);
  if (status === 403 && args[0] !== null)
    assert.equal(res.text, '{"unavailable":true}');
  return res;
};
const say = (seq, text = "Fictional test") => ({
  op: "say",
  seq,
  id: randomUUID(),
  text,
  zone: "Asia/Kolkata",
});
let passed = 0;
async function test(name, fn) {
  await fn();
  console.log("ok", ++passed, name);
}

const bind = { owner: p.owner, intent: "enroll" };
try {
  await test("Owner must be explicitly enrolled on the pinned migrated branch", async () => {
    await expect(403);
    assert.throws(() => psql("enroll", { ...bind, branch: "wrong" }));
    assert.equal(await scalar("select count(*) as x from public.users"), "0");
    psql("enroll", bind);
    assert.throws(() => psql("enroll", bind));
  });
  await test("Unsigned shell excludes conversation data", async () => {
    const r = await expect(200, null);
    assert(r.text.includes(p.revision) && !r.text.includes(p.owner));
    assert.match(
      r.headers["content-security-policy"],
      /frame-ancestors 'none'/,
    );
  });

  await test("No other endpoints or aliases", async () => {
    for (const path of [
      "/api/inngest",
      "/api/assistant",
      "/api/trpc",
      "/sign-up",
      "/dashboard",
      "/api/webhooks/clerk",
      "/api/webhooks/slack",
      "/api/files",
      "/sign-in",
      "/api/connect/google",
    ]) {
      for (const method of ["GET", "POST", "PUT"])
        assert.equal((await send(null, { path, method })).code, 404, path);
    }
    await expect(403, null, { headers: { host: "generated.vercel.app" } });
    await expect(403, null, { path: "/?redirect_url=evil" });
    await expect(403, undefined, { path: "/api/chat?test=true" });
  });
  await test("Frozen owner, expiry, target and Git revision checked per request", async () => {
    for (const [key, v] of Object.entries({
      HEDWIGS_TEST_OWNER_SHA256: "1".repeat(64),
      HEDWIGS_TEST_UNTIL: new Date(Date.now() + 300000).toISOString(),
      VERCEL_GIT_COMMIT_SHA: "0".repeat(40),
      VERCEL_ENV: "preview",
      HEDWIGS_PRODUCTION_READY: "1",
      HEDWIGS_RELEASE_STAGE: "active",
      HEDWIGS_TEST_GUARDS: "",
    })) {
      const old = process.env[key];
      process.env[key] = v;
      const n = lookups;
      await expect(403);
      assert.equal(lookups, n);
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    }
  });
  await test("Exact ingress, methods, Same-Origin and schema only", async () => {
    const count = reads + lookups;
    for (const headers of [
      { host: "hedwigs.site" },
      { "x-forwarded-host": "other.invalid" },
      { "x-forwarded-proto": "http" },
      { origin: "https://other.invalid" },
      { "sec-fetch-site": "same-site" },
      { "content-type": "text/plain" },
    ])
      await expect(403, undefined, { headers });
    for (const item of [
      { op: "approve" },
      { op: "send" },
      { ...say(0), userId: user },
      { ...say(0), owner: p.owner },
      { ...say(0), attachment: "x" },
      '{"op":"say","op":"read"}',
      say(0, "otp: 543210"),
      say(0, "http://example.test"),
      say(0, "x".repeat(3073)),
    ])
      await expect(403, item);
    await expect(403, undefined, { method: "PUT" });
    assert.equal(reads + lookups, count);
  });
  for (const [label, token] of Object.entries({
    empty: "none",
    forged: jwt({}, other),
    "wrong issuer": jwt({ iss: p.issuer + ".invalid" }),
    "foreign origin": jwt({ azp: origin + ".invalid" }),
    "missing azp": jwt({ azp: undefined }),
    expired: jwt({ exp: 1 }),
    "missing sid": jwt({ sid: undefined }),
    "foreign owner": jwt({ sub: "user_other14" }),
    actor: jwt({ act: { sub: user } }),
    workspace: jwt({ o: { id: "org_other" } }),
    pending: jwt({ sts: "pending" }),
    "long lifetime": jwt({ exp: Math.floor(Date.now() / 1000) + 600 }),
  })) {
    await test("deny session · " + label, async () => {
      const n = lookups;
      await expect(403, say(0), { token });
      assert.equal(lookups, n);
    });
  }
  await test("Live-status fixture rejects revoke, owner change, wrong instance, same-ID key rotation and outage", async () => {
    for (const bad of [
      { session: { status: "revoked" } },
      { session: { user_id: "user_other" } },
      { session: { last_active_organization_id: "org_other" } },
      { instance: { id: "ins_other" } },
      { instance: { environment_type: "development" } },
      { session: { expire_at: 1 } },
      { session: { actor: { id: "x" } } },
      { offline: true },
      { redirect: true },
    ]) {
      api = bad;
      await expect(403, say(0));
    }
    api = {};
    await expect(200);
    api = { key: other };
    await expect(403);
    api = {};
    assert.deepEqual(await snapshot(), [0, []]);
  });
  await test("PG TLS, replay and lost acknowledgment", async () => {
    const req = say(0, "Kal Sam ke saath 6 baje reminder");
    const first = await expect(200, req);
    assert.match(first.text, /AM or PM/);
    assert.equal((await expect(200, req)).text, first.text);
    await expect(409, { ...req, text: "Tanya" });
    const view = JSON.parse((await expect(200)).text);
    assert.equal(view.seq, 1);
    assert.equal(view.messages[0].content, req.text);
    const second = await expect(200, say(1, "shaam"));
    assert.match(second.text, /6:00\s*pm/i);
    await expect(409, req);
    assert(!(await expect(200, null)).text.includes("Tanya"));
  });
  await test("Two devices, one version, at most one outcome", async () => {
    const results = await Promise.all([
      send(say(2, "Alpha")),
      send(say(2, "Beta")),
    ]);
    assert.deepEqual(results.map((x) => x.code).sort(), [200, 409]);
    assert.equal((await snapshot())[0], 3);
  });

  await test("Migration drift and deletion hold fence read/write without new grants", async () => {
    const before = await snapshot();
    const m = (
      await admin.query(
        "select id,checksum from public._prisma_migrations limit 1",
      )
    ).rows[0];
    await admin.query(
      "update public._prisma_migrations set checksum='bad' where id=$1",
      [m.id],
    );
    await expect(403, say(3));
    await expect(403);
    await admin.query(
      "update public._prisma_migrations set checksum=$2 where id=$1",
      [m.id, m.checksum],
    );
    await admin.query("update public.users set deletion_scheduled_at=now()");
    await expect(403);
    await expect(403, say(3));
    await admin.query("update public.users set deletion_scheduled_at=null");
    await expect(409, { op: "erase", seq: 1, confirm: "erase this test chat" });
    await expect(403, { op: "erase", seq: 3, confirm: "yes" });
    assert.deepEqual(await snapshot(), before);
  });
  await test("Clear chat destroys content and fences stale retries", async () => {
    await expect(200, { op: "erase", seq: 3, confirm: "erase this test chat" });
    assert.deepEqual(await snapshot(), [4, []]);
    await expect(409, say(3));
  });
  await test("Sanitized local browser persists chat", async () => {
    await browserTest();
  });

  await test("Example email draft, approval and worker isolation", async () => {
    api = {};
    const first = JSON.parse(
      (await expect(200, say(7, "Prepare an email"))).text,
    );
    assert.match(first.answer, /Example only/);
    const second = JSON.parse((await expect(200, say(8, "yes send it"))).text);
    assert.match(second.answer, /actions are off/);
    for (const name of [
      "assistant_tasks",
      "pending_actions",
      "scheduled_emails",
      "corsair_accounts",
    ])
      assert.equal(
        await scalar("select count(*) as x from public." + name),
        "0",
      );
  });
  await test("Administrative stop holds signed sessions immediately", async () => {
    const before = await snapshot();
    psql("hold", { ...bind, intent: "hold" });
    await expect(403, say(9));
    await expect(403);
    assert.deepEqual(await snapshot(), before);
  });
  assert.equal(unexpected, 0);
  console.log({ passed, unexpected, realCalls: 0 });
} finally {
  server.close();
  server.closeAllConnections();
  await app.close();
  await admin.end();
}
async function browserTest() {
  const cert = read(join(dir, "loop.crt")),
    key = read(join(dir, "loop.key"));
  const spki = new X509Certificate(cert).publicKey.export({
    type: "spki",
    format: "der",
  });
  const pin = createHash("sha256").update(spki).digest("base64");
  const counts = { posts: 0, invalid: 0 };
  const secure = secureServer({ cert, key }, (req, res) => {
    // Only the two TLS termination headers are supplied by the local proxy.
    // Browser sets the origin, Fetch Metadata, bearer and body framing.
    if (req.method === "POST") {
      counts.posts++;
      if (
        req.headers.origin !== origin ||
        req.headers["sec-fetch-site"] !== "same-origin" ||
        !req.headers.authorization?.startsWith("Bearer ") ||
        !Number(req.headers["content-length"])
      )
        counts.invalid++;
    }
    req.headers["x-forwarded-proto"] = "https";
    req.headers["x-forwarded-host"] = req.headers.host;
    return app.getRequestHandler()(req, res);
  });
  secure.listen(0, "127.0.0.1");
  await once(secure, "listening");
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    env: original,
    args: [
      "--disable-background-networking",
      "--no-proxy-server",
      "--ignore-certificate-errors-spki-list=" + pin,
      "--host-resolver-rules=MAP " +
        host +
        " 127.0.0.1:" +
        secure.address().port +
        ", MAP * ~NOTFOUND",
    ],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      timezoneId: "Asia/Kolkata",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(6000);
    let browserTraffic = 0;
    const faults = [];
    page.on("pageerror", (e) => faults.push(e.message.slice(0, 147)));
    page.on("console", (m) => {
      if (m.type() === "error") faults.push(m.text().slice(0, 80));
    });
    await page.route("**/*", async (route) => {
      const request = route.request(),
        u = new URL(request.url());
      if (u.origin === p.issuer && u.pathname.endsWith(".js")) {
        return route.fulfill({
          contentType: "application/javascript",
          body: `
       const user={id:"${user}",organizationMemberships:[]};
       const session={id:"${sid}",status:"active",user,getToken:async()=>"${jwt()}",lastActiveToken:{jwt:{claims:{sub:user.id,sid:"${sid}",v:2}}}};
       const client={sessions:[session],activeSessions:[session]};
       window.Clerk={loaded:true,status:"ready",isSignedIn:true,user,session,client,organization:null,
        __internal_lastEmittedResources:{user,session,client,organization:null},on:(k,f)=>{if(k==="status")setTimeout(()=>f("ready"),0)},off:()=>{},
        addListener:(f,opt)=>{if(!opt?.skipInitialEmit)setTimeout(()=>f({user,session,client,organization:null}),0);return ()=>{}},
        signOut:()=>{},telemetry:{record:()=>{}}};`,
        });
      }
      if (
        u.origin !== origin ||
        (!["/", "/api/chat", "/favicon.ico"].includes(u.pathname) &&
          !/^\/(?:_next\/static|fonts|images|logo)\//.test(u.pathname))
      ) {
        browserTraffic++;
        return route.abort();
      }
      return route.continue();
    });
    try {
      await page.goto(origin + "/");
      const box = page.getByLabel("Message Hedwigs");
      const sendText = async (t) => {
        await box.fill(t);
        await page.getByRole("button", { name: "Send", exact: true }).click();
      };
      await box.waitFor();
      await page.screenshot({ path: path + "-home.png" });
      await sendText("Kal Sam ke saath 6 baje reminder");
      await page.getByText(/AM or PM/).waitFor();
      await page.reload();
      await page.getByText(/AM or PM/).waitFor();
      await sendText("shaam");
      await page.getByText(/6:00\s*pm/i).waitFor();
      await page.screenshot({ path: path + ".png" });
      assert.equal(await page.locator("input[type=file]").count(), 0);
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.setViewportSize({ width: 1280, height: 840 });
      await page.screenshot({ path: path + "-desktop.png" });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.getByRole("button", { name: /Private test/ }).click();
      await page.getByRole("button", { name: "Clear test chat" }).click();
      await page
        .getByRole("button", { name: "Confirm erase this test chat" })
        .click();
      await page.getByText("Hello, Mayank.").waitFor();
      assert.deepEqual(await snapshot(), [7, []]);
      assert.deepEqual(faults, []);
      api = { session: { status: "revoked" } };
      await page.reload();
      await page.getByText(/Chat locked/).waitFor();
      assert.equal(await box.count(), 0);
      assert.equal(browserTraffic, 0);
      assert(counts.posts >= 6);
      assert.equal(counts.invalid, 0);
      assert.equal(faults.length, 1);
      assert.match(
        faults[0],
        /^Failed to load resource: the server responded with a status of 403/,
      );
    } catch (err) {
      console.error(
        "Page checks",
        faults.map((s) => s.replace(/[a-zA-Z0-9._-]{24,}/g, "[redacted]")),
      );
      throw err;
    }
  } finally {
    await browser.close();
    secure.closeAllConnections();
    secure.close();
  }
}

console.log("Owner-test rehearsal complete");
