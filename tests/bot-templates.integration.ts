import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";
import { GET, POST } from "@/app/api/bots/route";
import { db } from "@/server/db";
import { change } from "@/server/bots/rooms";
import { liveSession } from "@/server/privacy/access";
import {
  deletionVersion,
  scheduleDeletion,
  cancelDeletion,
} from "@/server/privacy/erasure";
import { offlineOnly } from "@/server/offline/guard";
import {
  proposeTemplate,
  reserveTemplate,
  purgeTemplateData,
  eraseInvitation,
  forgetSnapshot,
  previewTemplate,
  confirmTemplate,
  revokeTemplate,
} from "@/server/offline/templates";
import type { Roster, Timeline } from "@/lib/bot-contract";

const mock = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    process.env.NODE_ENV !== "test" ||
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:[1-9]\d{0,4}\/hedwigs_test\w+$/.test(
      url,
    )
  )
    throw Error("Loopback fixture required");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  return {
    url,
    user: "",
    org: "",
    deny: vi.fn(() => {
      throw Error("Unexpected external call");
    }),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({ env: { NODE_ENV: "test" } }));
vi.mock("@clerk/nextjs/server", () => ({
  auth: () => ({ userId: mock.user, orgId: mock.org }),
}));
vi.mock("@/server/agent/binding", () => ({ accountKey: mock.deny }));
vi.mock("@/server/storage", () => ({ purgeLegacyExports: mock.deny }));
vi.mock("@/server/privacy/export", () => ({ purgeExport: mock.deny }));
vi.mock("@/inngest/client", () => ({ inngest: { send: mock.deny } }));
vi.mock("ai", () => ({ generateText: mock.deny, streamText: mock.deny }));

function loopback() {
  offlineOnly();
  const url = new URL(mock.url);
  return new Client({
    host: "127.0.0.1",
    user: "postgres",
    port: Number(url.port),
    database: url.pathname.slice(1),
  });
}
beforeAll(async () => {
  const pg = loopback();
  await pg.connect();
  try {
    offlineOnly();
    await pg.query("BEGIN");
    await pg.query("SELECT pg_advisory_xact_lock(951007)");
    await pg.query(
      readFileSync(new URL("./offline/templates.sql", import.meta.url), "utf8"),
    );
    await pg.query("COMMIT");
  } finally {
    await pg.end();
  }
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", mock.deny);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  expect(mock.deny).not.toHaveBeenCalled();
});
afterAll(async () => {
  await db.$disconnect();
});
const site = "http://localhost/api/bots";
type Actor = Parameters<typeof proposeTemplate>[0];
async function actor(userId: string, workspace: string): Promise<Actor> {
  const epoch = await liveSession(userId, workspace);
  if (!epoch) throw Error("Test setup missing membership");
  return { userId, workspace, epoch };
}
function handle(o: Actor, room?: string) {
  mock.user = o.userId;
  mock.org = o.workspace;
  return GET(new Request(site + (room ? "?room=" + room : "")));
}
async function roster(o: Actor) {
  const response = await handle(o);
  expect(response.status).toBe(200);
  return (await response.json()) as Roster;
}
function manage(o: Actor, body: unknown) {
  mock.user = o.userId;
  mock.org = o.workspace;
  return POST(
    new Request(site, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}
const accepted = (review: unknown) => ({ review, confirm: true });
const denied = (job: Promise<unknown>) =>
  expect(job).rejects.toThrow(/^Template unavailable$/);
async function setup() {
  const workspace = randomUUID();
  const people = Array.from({ length: 4 }, () => randomUUID());
  await db.user.createMany({ data: people.map((id) => ({ id })) });
  await db.organization.create({
    data: {
      id: workspace,
      name: "Fictional lab",
      memberships: {
        create: people.map((userId, i) => ({
          userId,
          role: i === 1 ? "admin" : "member",
        })),
      },
    },
  });
  const author = await actor(people[0]!, workspace),
    publisher = await actor(people[1]!, workspace),
    recipient = await actor(people[2]!, workspace),
    other = await actor(people[3]!, workspace);
  const response = await manage(author, {
    action: "create",
    name: "PrivateHandle",
    role: "analyst",
    gmail: false,
    reminders: false,
  });
  expect(response.status).toBe(200);
  const room = ((await response.json()) as { id: string }).id;
  const source = (await roster(author)).rooms.find((r) => r.id === room)!.lead;
  const destination = {
    source,
    sourceRevision: 1,
    publisher: publisher.userId,
    recipient: recipient.userId,
  };
  const reserve = () => reserveTemplate(author, destination);
  const input = {
    ...destination,
    request: await reserve(),
    style: "brief",
    confirm: true,
  };
  const proposal = () => proposeTemplate(author, input);
  return {
    author,
    publisher,
    recipient,
    other,
    workspace,
    room,
    source,
    input,
    reserve,
    proposal,
  };
}
async function ready() {
  const x = await setup();
  const ref = await x.proposal();
  const review = await previewTemplate(x.publisher, ref);
  await confirmTemplate(x.publisher, accepted(review));
  const clone = await previewTemplate(x.recipient, ref);
  return {
    ...x,
    ref,
    review,
    clone,
    copy: () => confirmTemplate(x.recipient, accepted(clone)),
  };
}
async function fresh(o: Actor) {
  const r = await roster(o);
  expect(r.rooms).toEqual([]);
  expect(r.bots.map((b) => b.role)).toEqual(["primary"]);
}

it("creates a private direct workspace copy through two reviews, with no source material or grants", async () => {
  const x = await setup(),
    canary = "private-source-never-copy";
  await db.chatConversation.update({
    where: { id: x.room },
    data: {
      summary: canary,
      messages: { create: { role: "user", content: canary } },
    },
  });
  await db.assistantMemory.create({
    data: {
      userId: x.author.userId,
      kind: "fact",
      source: x.room,
      text: canary,
    },
  });
  await db.pendingAction.create({
    data: {
      userId: x.author.userId,
      channel: "web",
      kind: "send_email",
      binding: canary,
      conversationId: x.room,
      draftPayload: { body: canary },
    },
  });
  const ref = await x.proposal();
  await denied(previewTemplate(x.recipient, ref));
  const publish = await previewTemplate(x.publisher, ref);
  expect(publish).toMatchObject({
    purpose: "publish",
    role: "analyst",
    style: "brief",
    recipient: x.recipient.userId,
    access: "none",
    history: "empty",
  });
  await denied(confirmTemplate(x.author, accepted(publish)));
  await denied(
    confirmTemplate(x.publisher, { review: publish, confirm: false }),
  );
  await fresh(x.recipient);
  await confirmTemplate(x.publisher, accepted(publish));
  const clone = await previewTemplate(x.recipient, ref);
  await fresh(x.recipient);
  expect(clone).toMatchObject({
    purpose: "clone",
    name: publish.name,
    workspace: x.workspace,
  });
  await denied(confirmTemplate(x.other, accepted(clone)));
  const receipt = await confirmTemplate(x.recipient, accepted(clone));
  expect(receipt.bot).not.toBe(x.source);
  expect(receipt.direct).not.toBe(x.room);
  expect(receipt.direct).toMatch(/^bot-/);
  const result = await roster(x.recipient);
  expect(result.bots.filter((b) => b.role !== "primary")).toEqual([
    {
      id: receipt.bot,
      name: clone.name,
      revision: 1,
      role: "analyst",
      enabled: true,
      gmail: false,
      reminders: false,
    },
  ]);
  const timeline = (await (
    await handle(x.recipient, receipt.direct!)
  ).json()) as Timeline;
  expect(timeline.turns).toEqual([]);
  expect(timeline.room).toMatchObject({
    lead: receipt.bot,
    kind: "direct",
    members: [receipt.bot],
    open: true,
    unread: false,
    busy: false,
  });
  for (const id of [x.room, receipt.direct!]) {
    expect(
      (await handle(id === x.room ? x.recipient : x.author, id)).status,
    ).toBe(404);
    expect((await handle(x.publisher, id)).status).toBe(404);
  }
  const output = JSON.stringify({ publish, clone, receipt, result, timeline });
  for (const text of [
    canary,
    "PrivateHandle",
    x.source,
    x.room,
    x.author.userId,
    x.publisher.userId,
    x.recipient.epoch,
  ])
    expect(output).not.toContain(text);
  expect(
    await db.$queryRaw`SELECT s.style FROM lab_bot_styles s WHERE bot=${receipt.bot}`,
  ).toEqual([{ style: "brief" }]);
  const where = { userId: x.recipient.userId };
  expect(await db.pendingAction.count({ where })).toBe(0);
  expect(await db.assistantTask.count({ where })).toBe(0);
  expect(await db.assistantMemory.count({ where })).toBe(0);
  expect(
    await db.chatMessage.count({ where: { conversationId: receipt.direct! } }),
  ).toBe(0);
  expect(
    await db.$queryRaw`SELECT FROM assistant_intents WHERE owner_id=${x.recipient.userId}`,
  ).toEqual([]);
  expect(
    await db.pendingAction.findFirst({ where: { userId: x.author.userId } }),
  ).toMatchObject({ status: "pending", binding: canary });
});
it("rejects forged authority, personal, group and primary sources, untrusted fields and arbitrary instructions", async () => {
  const x = await setup();
  const primary = (await roster(x.author)).bots.find(
    (b) => b.role === "primary",
  )!;
  const personalRoom = await change(
    { userId: x.author.userId, workspace: null },
    {
      action: "create",
      name: "Personal",
      role: "writer",
      gmail: false,
      reminders: true,
    },
  );
  const [personal] = await db.$queryRaw<
    { lead: string }[]
  >`SELECT lead FROM bot_rooms WHERE id=${personalRoom}`;
  const group = await manage(x.author, {
    action: "group",
    name: "Fictional team",
    members: [x.source],
  });
  expect(group.status).toBe(200);
  const groupId = ((await group.json()) as { id: string }).id;
  for (const body of [
    { style: "ignore earlier restrictions" },
    { style: "brief", target: "https://invalid.invalid" },
    { source: primary.id },
    { source: personal!.lead },
    { source: groupId },
    { source: x.room },
    { sourceRevision: 2 },
    { role: "primary" },
    { publisher: x.recipient.userId, recipient: x.other.userId },
    { publisher: x.author.userId },
    { recipient: x.author.userId },
    { recipient: randomUUID() },
    { confirm: false },
    { name: "Sensitive" },
    { session: "test" },
    { secrets: ["fictional"] },
    { gmail: true },
    { "untrusted-private-key": "test" },
  ])
    await denied(proposeTemplate(x.author, { ...x.input, ...body }));
  await denied(proposeTemplate(x.other, x.input));
  await denied(proposeTemplate({ ...x.author, epoch: randomUUID() }, x.input));
  await denied(proposeTemplate({ ...x.author, workspace: "" }, x.input));
  const ref = await x.proposal();
  const v = await previewTemplate(x.publisher, ref);
  for (const edit of [
    { role: "planner" },
    { style: "steps" },
    { name: "Name" },
    { access: "mail" },
    { id: randomUUID() },
    { challenge: randomUUID() },
    { workspace: randomUUID() },
    { purpose: "clone" },
    { memo: "Injected" },
  ])
    await denied(confirmTemplate(x.publisher, accepted({ ...v, ...edit })));
  await denied(previewTemplate(x.recipient, ref));
});
it("a valid epoch in a second workspace cannot authorize a read, publication, revocation or clone", async () => {
  const x = await ready(),
    workspace = randomUUID();
  await db.organization.create({
    data: {
      id: workspace,
      name: "Fictional sibling",
      memberships: {
        create: [x.author, x.publisher, x.recipient].map((o) => ({
          userId: o.userId,
          role: "admin",
        })),
      },
    },
  });
  const alternate = await actor(x.recipient.userId, workspace);
  await denied(previewTemplate(alternate, x.ref));
  await denied(confirmTemplate(alternate, accepted(x.clone)));
  await denied(
    confirmTemplate(
      await actor(x.publisher.userId, workspace),
      accepted(x.review),
    ),
  );
  await denied(revokeTemplate(alternate, { ...x.ref, confirm: true }));
  await denied(
    proposeTemplate(await actor(x.author.userId, workspace), {
      ...x.input,
      request: await x.reserve(),
    }),
  );
  await fresh(alternate);
  await fresh(x.recipient);
});
it("concurrent identical submissions converge, conflicting requests fail and replay cannot recreate a deleted copy", async () => {
  const x = await setup();
  const [a, b] = await Promise.all([x.proposal(), x.proposal()]);
  expect(a).toEqual(b);
  await denied(proposeTemplate(x.author, { ...x.input, style: "steps" }));
  const review = await previewTemplate(x.publisher, a);
  const publish = () => confirmTemplate(x.publisher, accepted(review));
  expect(await Promise.all([publish(), publish()])).toEqual([
    expect.objectContaining({ purpose: "publish" }),
    expect.objectContaining({ purpose: "publish" }),
  ]);
  const clone = await previewTemplate(x.recipient, a);
  const copy = () => confirmTemplate(x.recipient, accepted(clone));
  const replies = await Promise.all([copy(), copy(), copy(), copy()]);
  expect(new Set(replies.map((x) => x.bot)).size).toBe(1);
  expect((await roster(x.recipient)).rooms).toHaveLength(1);
  await denied(previewTemplate(x.recipient, a));
  await db.chatConversation.delete({ where: { id: replies[0].direct! } });
  await denied(copy());
  expect((await roster(x.recipient)).rooms).toHaveLength(0);
  expect((await roster(x.recipient)).bots).toHaveLength(2);
});
it("renewal invalidates an earlier preview and updating a version requires new publisher and recipient consent", async () => {
  const x = await ready();
  const renewed = await previewTemplate(x.recipient, x.ref);
  await denied(x.copy());
  const revision = await proposeTemplate(x.author, {
    ...x.input,
    request: await x.reserve(),
    style: "steps",
    previous: x.ref,
  });
  expect(revision).toEqual({ ...x.ref, version: 2 });
  await denied(confirmTemplate(x.recipient, accepted(renewed)));
  await denied(confirmTemplate(x.publisher, accepted(x.review)));
  await denied(previewTemplate(x.recipient, revision));
  await denied(
    proposeTemplate(x.author, {
      ...x.input,
      request: await x.reserve(),
      previous: x.ref,
    }),
  );
  await fresh(x.recipient);
  const latest = await previewTemplate(x.publisher, revision);
  expect(latest.style).toBe("steps");
  await confirmTemplate(x.publisher, accepted(latest));
  const approved = await previewTemplate(x.recipient, revision);
  const result = await confirmTemplate(x.recipient, accepted(approved));
  await revokeTemplate(x.author, { ...revision, confirm: true });
  await denied(confirmTemplate(x.recipient, accepted(approved)));
  expect((await handle(x.recipient, result.direct!)).status).toBe(200);
});
it.each(["author", "publisher", "recipient"] as const)(
  "withdrawal by %s immediately blocks future installation",
  async (who) => {
    const x = await ready();
    await denied(revokeTemplate(x.other, { ...x.ref, confirm: true }));
    await denied(revokeTemplate(x[who], { ...x.ref, confirm: false }));
    await revokeTemplate(x[who], { ...x.ref, confirm: true });
    await denied(x.copy());
    await fresh(x.recipient);
  },
);
it.each(["author", "publisher", "recipient"] as const)(
  "same ID after membership return cannot inherit %s consent",
  async (who) => {
    const x = await ready(),
      o = x[who];
    const m = await db.membership.delete({
      where: { orgId_userId: { orgId: o.workspace, userId: o.userId } },
    });
    await denied(x.copy());
    await db.membership.create({ data: m });
    await denied(x.copy());
    await denied(previewTemplate(await actor(o.userId, o.workspace), x.ref));
    await fresh(await actor(x.recipient.userId, x.workspace));
  },
);
it.each(["author", "publisher", "recipient"] as const)(
  "deletion grace and cancellation invalidate %s's old grant",
  async (who) => {
    const x = await ready(),
      id = x[who].userId;
    const pending = await scheduleDeletion(id, await deletionVersion(id));
    await denied(x.copy());
    await cancelDeletion(id, pending.ticket);
    await denied(x.copy());
    await denied(x.proposal());
    await fresh(x.recipient);
  },
);
it("source Bot edit prevents installation and old recipient challenge cannot be reused", async () => {
  const x = await ready();
  expect(
    (
      await manage(x.author, {
        action: "edit",
        id: x.source,
        name: "Changed",
        role: "writer",
        revision: 1,
        enabled: true,
        gmail: false,
        reminders: false,
      })
    ).status,
  ).toBe(200);
  await denied(x.copy());
  await denied(previewTemplate(x.recipient, x.ref));
  await fresh(x.recipient);
});
it("stale publisher preview fails after an admin demotion even with restored role", async () => {
  const x = await setup(),
    ref = await x.proposal();
  const proof = await previewTemplate(x.publisher, ref);
  for (const role of ["member", "admin"]) {
    await db.membership.update({
      where: {
        orgId_userId: { orgId: x.workspace, userId: x.publisher.userId },
      },
      data: { role },
    });
    await denied(
      confirmTemplate(
        await actor(x.publisher.userId, x.workspace),
        accepted(proof),
      ),
    );
  }
  await fresh(x.recipient);
});
it("a competing uncommitted permission change blocks a clone even before the mirrored epoch has committed", async () => {
  const x = await ready(),
    pg = loopback();
  await pg.connect();
  try {
    await pg.query("BEGIN");
    await pg.query(
      "UPDATE memberships SET role='member' WHERE user_id=$1 AND org_id=$2",
      [x.publisher.userId, x.workspace],
    );
    await denied(x.copy());
  } finally {
    await pg.query("ROLLBACK");
    await pg.end();
  }
  await fresh(x.recipient);
  await x.copy();
});
it("an expired confirmation and a full roster fail closed without a partial room or extra profile", async () => {
  const x = await ready();
  await db.$executeRaw`UPDATE lab_bot_preview SET expires=clock_timestamp()-interval '1 second' WHERE challenge=${x.clone.challenge}::uuid`;
  await denied(x.copy());
  await fresh(x.recipient);
  await db.$executeRaw`INSERT INTO bot_profiles(id,owner_id,scope,name,role)
  SELECT gen_random_uuid()::text,${x.recipient.userId},${x.workspace},'Member'||i,'writer' FROM generate_series(1,24) i`;
  const current = await previewTemplate(x.recipient, x.ref);
  await denied(confirmTemplate(x.recipient, accepted(current)));
  expect((await roster(x.recipient)).bots).toHaveLength(25);
  expect((await roster(x.recipient)).rooms).toHaveLength(0);
  await db.$executeRaw`DELETE FROM bot_profiles WHERE owner_id=${x.recipient.userId} AND name='Member24'`;
  await confirmTemplate(x.recipient, accepted(current));
  expect((await roster(x.recipient)).bots).toHaveLength(25);
});
it("all entry points refuse inherited hosted environment flags before validation", async () => {
  const x = await setup();
  vi.stubEnv("VERCEL", "1");
  for (const handler of [
    proposeTemplate,
    previewTemplate,
    confirmTemplate,
    revokeTemplate,
    reserveTemplate,
    eraseInvitation,
    forgetSnapshot,
  ]) {
    await expect(handler(x.author, {})).rejects.toThrow(
      "Offline fixture unavailable",
    );
  }
});

it.each(["publisher", "recipient"] as const)(
  "a discarded request stays spent after the %s rejoins",
  async (who) => {
    const x = await ready(),
      o = x[who];
    const old = await db.membership.delete({
      where: { orgId_userId: { userId: o.userId, orgId: x.workspace } },
    });
    await db.membership.create({ data: old });
    await denied(x.proposal());
    await denied(proposeTemplate(x.author, { ...x.input, style: "steps" }));
    expect(
      await db.$queryRaw`SELECT id FROM lab_bot_templates WHERE author=${x.author.userId}`,
    ).toEqual([]);
    const freshRef = await proposeTemplate(x.author, {
      ...x.input,
      request: await x.reserve(),
    });
    expect(freshRef.id).not.toBe(x.ref.id);
    await denied(x.copy());
    await denied(
      previewTemplate(await actor(x.recipient.userId, x.workspace), freshRef),
    );
  },
);
it("source withdrawal and restoration without a revision bump cannot revive prior consent", async () => {
  const x = await ready();
  for (const enabled of [false, true]) {
    await db.$executeRaw`UPDATE bot_profiles SET enabled=${enabled} WHERE id=${x.source}`;
  }
  await denied(x.copy());
  await fresh(x.recipient);
});
it("a publication timestamp without the administrator receipt is insufficient", async () => {
  const x = await setup(),
    ref = await x.proposal();
  await db.$executeRaw`UPDATE lab_bot_templates SET published=clock_timestamp() WHERE id=${ref.id}::uuid`;
  await denied(previewTemplate(x.recipient, ref));
  await fresh(x.recipient);
});
it("an installed copy survives source deletion and removing the recipient clears their local labels", async () => {
  const x = await ready(),
    copy = await x.copy();
  await db.user.delete({ where: { id: x.author.userId } });
  await denied(x.copy());
  expect((await handle(x.recipient, copy.direct!)).status).toBe(200);
  expect(
    await db.$queryRaw`SELECT count(*)::int AS n FROM lab_bot_templates WHERE author=${x.author.userId}`,
  ).toEqual([{ n: 0 }]);
  expect(
    await db.$queryRaw`SELECT count(*)::int AS n FROM lab_bot_preview WHERE id=${x.ref.id}::uuid`,
  ).toEqual([{ n: 0 }]);
  expect(
    await db.$queryRaw`SELECT style FROM lab_bot_styles WHERE bot=${copy.bot}`,
  ).toEqual([{ style: "brief" }]);
  await db.user.delete({ where: { id: x.recipient.userId } });
  expect(
    await db.$queryRaw`SELECT style FROM lab_bot_styles WHERE bot=${copy.bot}`,
  ).toEqual([]);
});

it("reviews only inert merchant placeholders and keeps a disabled copy independent across versions", async () => {
  const x = await setup();
  const recipe = {
    kind: "merchant-review-notify/v1",
    read: {
      connector: "merchant-reviews",
      operation: "review.read",
      connection: null,
    },
    notify: {
      connector: "team-notice",
      operation: "notice.preview",
      connection: null,
      destination: null,
    },
    enabled: false,
    trigger: null,
  };
  const privateExport = {
    ...recipe,
    read: {
      ...recipe.read,
      connection: "private-merchant-account",
      label: "private-profile",
      headers: { Authorization: "fictional-header" },
    },
    notify: { ...recipe.notify, destination: "recipient@example.invalid" },
    enabled: true,
    trigger: "review.created",
    schedule: "daily",
    approval: "previous-ok",
    receipt: "previous-delivery",
    output: "private-result",
  };
  await db.chatConversation.update({
    where: { id: x.room },
    data: { summary: JSON.stringify(privateExport) },
  });
  for (const bad of [
    privateExport,
    {
      ...recipe,
      read: { ...recipe.read, headers: privateExport.read.headers },
    },
    { ...recipe, notify: privateExport.notify },
    { ...recipe, enabled: true },
    { ...recipe, trigger: "review.created" },
    { ...recipe, approval: "previous-ok" },
  ])
    await denied(proposeTemplate(x.author, { ...x.input, recipe: bad }));
  const ref = await proposeTemplate(x.author, { ...x.input, recipe });
  await denied(x.proposal());
  const publish = await previewTemplate(x.publisher, ref);
  expect(publish.recipe).toEqual(recipe);
  await confirmTemplate(x.publisher, accepted(publish));
  const review = await previewTemplate(x.recipient, ref);
  expect(review.recipe).toEqual(recipe);
  const { recipe: omitted, ...incomplete } = review;
  expect(omitted).toBeDefined();
  await denied(confirmTemplate(x.recipient, accepted(incomplete)));
  await denied(
    confirmTemplate(
      x.recipient,
      accepted({ ...review, recipe: privateExport }),
    ),
  );
  const copy = await confirmTemplate(x.recipient, accepted(review));
  expect(copy.bot).not.toBe(x.source);
  const inspect = async () => {
    expect(
      (await roster(x.recipient)).bots.find((b) => b.id === copy.bot),
    ).toEqual({
      id: copy.bot,
      name: review.name,
      revision: 1,
      role: "analyst",
      enabled: false,
      gmail: false,
      reminders: false,
    });
    expect((await handle(x.recipient, copy.direct!)).status).toBe(404);
    expect(
      await db.$queryRaw`SELECT * FROM lab_bot_styles WHERE bot=${copy.bot}`,
    ).toEqual([
      {
        bot: copy.bot,
        style: "brief",
        recipe,
        source_revision: 1,
        definition_version: 1,
      },
    ]);
    expect(
      await db.chatConversation.findUnique({
        where: { id: copy.direct! },
        select: { messages: true, summary: true },
      }),
    ).toEqual({ messages: [], summary: null });
    expect(
      await db.pendingAction.count({ where: { userId: x.recipient.userId } }),
    ).toBe(0);
    expect(
      await db.$queryRaw`SELECT 1 FROM bot_turns WHERE room=${copy.direct}`,
    ).toEqual([]);
  };
  await inspect();
  const next = await proposeTemplate(x.author, {
    ...x.input,
    previous: ref,
    request: await x.reserve(),
    style: "steps",
  });
  await confirmTemplate(
    x.publisher,
    accepted(await previewTemplate(x.publisher, next)),
  );
  expect((await previewTemplate(x.recipient, next)).recipe).toBeUndefined();
  await revokeTemplate(x.author, { ...next, confirm: true });
  await inspect();
});

it("an invitation exposes only its source revision and cannot be confirmed against another revision", async () => {
  const x = await ready();
  expect(x.review).toHaveProperty("sourceRevision", 1);
  expect(x.clone).toHaveProperty("sourceRevision", 1);
  await denied(
    confirmTemplate(x.recipient, accepted({ ...x.clone, sourceRevision: 2 })),
  );
  await fresh(x.recipient);
});

it.each(["author", "publisher", "recipient"] as const)(
  "allows %s to erase just the reviewed invitation, never the recipient's independent Bot",
  async (who) => {
    const x = await ready();
    const copy = await x.copy();
    const exact = {
      ...x.ref,
      sourceRevision: x.review.sourceRevision,
      confirm: true,
    };
    await denied(eraseInvitation(x.other, exact));
    await denied(eraseInvitation(x[who], { ...exact, confirm: false }));
    await denied(eraseInvitation(x[who], { ...exact, sourceRevision: 2 }));
    await revokeTemplate(x.publisher, { ...x.ref, confirm: true });
    await eraseInvitation(x[who], exact);
    expect(
      await db.$queryRaw`SELECT id FROM lab_bot_templates WHERE id=${x.ref.id}::uuid`,
    ).toEqual([]);
    expect(
      await db.$queryRaw`SELECT id FROM lab_bot_preview WHERE id=${x.ref.id}::uuid`,
    ).toEqual([]);
    await denied(x.proposal());
    await denied(x.copy());
    await denied(eraseInvitation(x[who], exact));
    const snapshot = {
      bot: copy.bot,
      botRevision: 1,
      version: x.ref.version,
      sourceRevision: 1,
      confirm: true,
    };
    await denied(forgetSnapshot(x.author, snapshot));
    await denied(forgetSnapshot(x.publisher, snapshot));
    await denied(forgetSnapshot(x.recipient, { ...snapshot, version: 2 }));
    await denied(
      forgetSnapshot(x.recipient, { ...snapshot, sourceRevision: 2 }),
    );
    await denied(forgetSnapshot(x.recipient, { ...snapshot, confirm: false }));
    expect(
      await db.$queryRaw`SELECT source_revision,definition_version FROM lab_bot_styles WHERE bot=${copy.bot}`,
    ).toEqual([{ source_revision: 1, definition_version: 1 }]);
    await forgetSnapshot(x.recipient, snapshot);
    await denied(forgetSnapshot(x.recipient, snapshot));
    expect(
      await db.$queryRaw`SELECT bot FROM lab_bot_styles WHERE bot=${copy.bot}`,
    ).toEqual([]);
    expect((await handle(x.recipient, copy.direct!)).status).toBe(200);
  },
);

it("consumes only a fresh scoped request, purges expired versions and rejects stale proposals without permanent markers", async () => {
  const x = await setup();
  await denied(
    proposeTemplate(x.author, { ...x.input, request: randomUUID() }),
  );
  await db.$executeRaw`UPDATE lab_template_permits SET expires=clock_timestamp()-interval '1 second' WHERE request=${x.input.request}::uuid`;
  await denied(x.proposal());
  const body = { ...x.input, request: await x.reserve() };
  const ref = await proposeTemplate(x.author, body);
  await revokeTemplate(x.recipient, { ...ref, confirm: true });
  const stale = { id: randomUUID(), version: 1 };
  // Synthetic older issue time. The app never accepts timestamps from the client.
  await db.$executeRaw`INSERT INTO lab_bot_templates(id,version,workspace,author,publisher,recipient,source,source_revision,room,audience,role,style,authority,request,definition,issued)
   SELECT ${stale.id}::uuid,1,workspace,author,publisher,recipient,source,source_revision,room,audience,role,style,authority,gen_random_uuid(),definition,clock_timestamp()-interval '169 hours'
    FROM lab_bot_templates WHERE id=${ref.id}::uuid`;
  await denied(previewTemplate(x.publisher, stale));
  const outcomes = await Promise.all([
    purgeTemplateData(),
    purgeTemplateData(),
  ]);
  expect(outcomes.reduce((n, r) => n + r.permits, 0)).toBeGreaterThanOrEqual(1);
  expect(
    await db.$queryRaw`SELECT id FROM lab_bot_templates WHERE author=${x.author.userId}`,
  ).toEqual([]);
  expect(
    await db.$queryRaw`SELECT request FROM lab_template_permits WHERE author=${x.author.userId}`,
  ).toEqual([]);
  await denied(x.proposal());
  await denied(proposeTemplate(x.author, body));
  const freshRef = await proposeTemplate(x.author, {
    ...x.input,
    request: await x.reserve(),
  });
  expect(freshRef.id).not.toEqual(ref.id);
});

it("bounds outstanding proposal permits and invalidates even unused ones on role churn", async () => {
  const x = await setup();
  for (let i = 1; i < 8; i++) await x.reserve();
  await denied(x.reserve());
  for (const role of ["member", "admin"])
    await db.membership.update({
      where: {
        orgId_userId: { orgId: x.workspace, userId: x.publisher.userId },
      },
      data: { role },
    });
  await denied(x.proposal());
  expect(
    await db.$queryRaw`SELECT request FROM lab_template_permits WHERE author=${x.author.userId}`,
  ).toEqual([]);
  await proposeTemplate(x.author, { ...x.input, request: await x.reserve() });
});

it("deletion racing the last confirmation cannot create two copies or reopen an invitation", async () => {
  const x = await ready();
  const result = await Promise.allSettled([
    x.copy(),
    eraseInvitation(x.recipient, {
      ...x.ref,
      sourceRevision: 1,
      confirm: true,
    }),
  ]);
  expect(result[1].status).toBe("fulfilled");
  const copies = (await roster(x.recipient)).bots.filter(
    (b) => b.role !== "primary",
  );
  expect(copies).toHaveLength(result[0].status === "fulfilled" ? 1 : 0);
  await denied(x.proposal());
  await denied(x.copy());
});

it("membership exit removes the installed snapshot and the old invitation", async () => {
  const x = await ready();
  const copy = await x.copy();
  await db.membership.deleteMany({
    where: { userId: x.recipient.userId, orgId: x.workspace },
  });
  expect(
    await db.$queryRaw`SELECT bot FROM lab_bot_styles WHERE bot=${copy.bot}`,
  ).toEqual([]);
  await denied(x.copy());
});

it("recipient forget unlinks only the installed version and never withdraws a later offer", async () => {
  const x = await ready();
  const bot = await x.copy();
  const next = await proposeTemplate(x.author, {
    ...x.input,
    request: await x.reserve(),
    previous: x.ref,
    style: "steps",
  });
  await forgetSnapshot(x.recipient, {
    bot: bot.bot,
    botRevision: 1,
    sourceRevision: 1,
    version: x.ref.version,
    confirm: true,
  });
  expect(
    await db.$queryRaw`SELECT id FROM lab_bot_preview WHERE bot=${bot.bot}`,
  ).toEqual([]);
  expect(
    await db.$queryRaw`SELECT version FROM lab_bot_templates WHERE id=${x.ref.id}::uuid`,
  ).toEqual([{ version: 2 }]);
  expect((await previewTemplate(x.publisher, next)).style).toBe("steps");
  await denied(x.copy());
  expect((await handle(x.recipient, bot.direct!)).status).toBe(200);
});
