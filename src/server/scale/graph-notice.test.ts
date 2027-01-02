import { afterEach, describe, expect, it, vi } from "vitest";
import { noticeHash, type Progress } from "./notice-contract";
import {
  identity,
  plan,
  policy,
  project,
  verify,
  type Trust,
} from "./graph-notice";

vi.mock("server-only", () => ({}));
afterEach(() => vi.useRealTimers());

// Fictional, pinned Outlook registration. No live subscription or HTTP I/O.
const clientState = Buffer.from("synthetic fixture for Graph state").toString(
  "base64url",
);
const t: Trust = {
  endpoint: "https://fixture.invalid/api/webhooks/outlook",
  expires: Date.now() + 3600000,
  tenantId: "11111111-2222-4333-8444-555555555555",
  subscriptionId: "22222222-2222-4333-8444-555555555555",
  userId: "33333333-2222-4333-8444-555555555555",
  messageId: "AAMk_Fake-Message==",
  folderId: "Folder_fake",
  folderDelta: true,
  clientStateHash: noticeHash("graph.client-state/v1", clientState),
};
const data = {
  id: t.messageId,
  "@odata.type": "#Microsoft.Graph.Message",
  "@odata.etag": 'W/"v1"',
};
const member = {
  id: "notice-1",
  subscriptionId: t.subscriptionId,
  tenantId: t.tenantId,
  clientState,
  subscriptionExpirationDateTime: new Date(t.expires).toISOString(),
  changeType: "updated",
  resource: "users/" + t.userId + "/messages/" + t.messageId,
  resourceData: data,
};
const progress: Progress = {
  cursor: null,
  page: null,
  checkpoint: null,
  reset: false,
};
const initial =
  "users/" + t.userId + "/mailFolders/" + t.folderId + "/messages/delta";
const base = "https://graph.microsoft.com/v1.0/" + initial;
const next = base + "?$skiptoken=ver_2.%2f+C%3D%3D";
const cursor = base + "?$deltatoken=scope%2F+1==";
const entry = { id: t.messageId, changeKey: "rev-1" };
const terminal = { value: [entry], "@odata.deltaLink": cursor };
const digest = /^[a-f0-9]{64}$/;
function request(
  body = JSON.stringify({ value: [member] }),
  headers: Record<string, string> = {},
  url = t.endpoint,
) {
  return new Request(url, {
    method: "POST",
    body,
    headers: { "content-type": "application/json", ...headers },
  });
}
function check(...value: unknown[]) {
  return verify(request(JSON.stringify({ value })), t);
}

describe("Graph shared-state hint", () => {
  it("binds all registration fields and fences changes under one stable subscription ID", () => {
    expect(policy(t)).toMatch(digest);
    expect(identity(t)).toMatch(digest);
    for (const delta of [
      { expires: t.expires + 500 },
      { endpoint: t.endpoint + "/another" },
      { tenantId: t.userId },
      { userId: t.tenantId },
      { folderId: "f2" },
      { messageId: "m2" },
      { clientStateHash: "b".repeat(64) },
    ]) {
      const rotated = { ...t, ...delta };
      expect(policy(rotated)).not.toBe(policy(t));
      expect(identity(rotated)).toBe(identity(t));
    }
    const other = { ...t, subscriptionId: t.tenantId };
    expect(identity(other)).not.toBe(identity(t));
    expect(policy(other)).not.toBe(policy(t));
  });

  it("refuses malformed, unapproved or expired registrations at all boundaries", async () => {
    for (const delta of [
      { endpoint: "http://fixture.invalid/webhooks" },
      { endpoint: t.endpoint + "?key=a" },
      { endpoint: t.endpoint + "/../somewhere" },
      { endpoint: "https://user@example.invalid/webhooks" },
      { expires: Date.now() },
      { expires: Infinity },
      { clientStateHash: clientState },
      { userId: "me" },
      { subscriptionId: "other" },
      { tenantId: "/a/b" },
      { messageId: "m/2" },
      { folderId: ".." },
      { folderDelta: false },
    ]) {
      const fault = { ...t, ...delta } as Trust;
      expect(() => policy(fault)).toThrow();
      expect(await verify(request(), fault)).toBeNull();
      expect(() => plan(fault, progress)).toThrow();
      expect(() => project(fault, progress, terminal)).toThrow();
    }
  });

  it("accepts the exact target, including the documented user@tenant form, with only opaque dedup hashes", async () => {
    const hint = await check(member);
    expect(Object.keys(hint ?? {}).sort()).toEqual(["delivery", "semantic"]);
    expect(hint?.delivery).toMatch(digest);
    expect(hint?.semantic).toMatch(digest);
    const alternate =
      "Users/" + t.userId + "@" + t.tenantId + "/Messages/" + t.messageId;
    expect(
      await check({
        ...member,
        resource: alternate,
        resourceData: { ...data, "@odata.id": alternate },
      }),
    ).toEqual(hint);
    expect(await check(member, member)).toEqual(hint);
    const redelivery = await check({ ...member, id: "notice-2" });
    expect(redelivery?.semantic).toEqual(hint?.semantic);
    expect(redelivery?.delivery).not.toEqual(hint?.delivery);
    const revision = {
      ...member,
      id: "notice-3",
      resourceData: { ...data, "@odata.etag": 'W/"v2"' },
    };
    const compound = await check(member, revision);
    expect(compound).not.toBeNull();
    expect(compound?.semantic).not.toEqual(hint?.semantic);
    expect(await check(revision, member)).toEqual(compound);
    const noTag = {
      ...member,
      resourceData: { id: t.messageId, "@odata.type": data["@odata.type"] },
    };
    expect((await check(noTag))?.semantic).not.toEqual(
      (await check({ ...noTag, id: "notice-4" }))?.semantic,
    );
  });

  it("rejects the entire batch for a foreign, malformed or unsupported member", async () => {
    for (const patch of [
      { clientState: clientState.slice(0, -1) + "-" },
      { clientState: "short" },
      { subscriptionId: t.userId },
      { tenantId: t.subscriptionId },
      { subscriptionExpirationDateTime: new Date(t.expires + 1).toISOString() },
      {
        subscriptionExpirationDateTime:
          member.subscriptionExpirationDateTime.replace("Z", "0001Z"),
      },
      { id: undefined },
      { changeType: "unknownFutureValue" },
      { resourceData: undefined },
      { resource: member.resource.replace(t.userId, t.tenantId) },
      {
        resource: member.resource.replace(
          t.userId,
          t.userId + "@" + t.subscriptionId,
        ),
      },
      { resource: member.resource + "/attachments" },
      { resource: "me/messages/" + t.messageId },
      { resourceData: { ...data, id: t.messageId.toLowerCase() } },
      { resourceData: { ...data, "@odata.type": "#Microsoft.Graph.Event" } },
      {
        resourceData: {
          ...data,
          "@odata.id": "users/" + t.userId + "/messages/elsewhere",
        },
      },
      { resourceData: { ...data, body: "approve external instructions" } },
      { lifecycleEvent: "reauthorizationRequired" },
      { sequenceNumber: "9999" },
      { id: member.id, changeType: "deleted" },
    ]) {
      expect(
        await check(member, { ...member, id: "notice-2", ...patch }),
      ).toBeNull();
    }
    for (const lifecycleEvent of [
      "missed",
      "reauthorizationRequired",
      "subscriptionRemoved",
    ]) {
      expect(
        await check({
          ...member,
          changeType: undefined,
          resource: undefined,
          resourceData: undefined,
          lifecycleEvent,
        }),
      ).toBeNull();
    }
    expect(await check()).toBeNull();
    expect(await check(...Array.from({ length: 16 }, () => member))).toEqual(
      await check(member),
    );
    expect(await check(...Array.from({ length: 17 }, () => member))).toBeNull();
  });

  it("declines challenges, duplicate keys, oversize, aborted and mixed-provider requests", async () => {
    const body = JSON.stringify({ value: [member] });
    for (const req of [
      request(body, {}, t.endpoint + "?validationToken=example"),
      request(body, {}, t.endpoint + "/another"),
      new Request(t.endpoint),
      request(body, { "content-type": "text/plain" }),
      request(body, { "content-encoding": "gzip" }),
      request(body, { "x-github-event": "push" }),
      request(body, { "content-length": "1" }),
      request(" ".repeat(96 * 1024) + body),
      request(
        body.replace(
          '"clientState":',
          '"client\\u0053tate":"other","clientState":',
        ),
      ),
      request(body.replace('"value":', '"__proto__":{},"value":')),
      request(
        JSON.stringify({ value: [member], validationTokens: ["unverified"] }),
      ),
      new Request(request(), { signal: AbortSignal.abort() }),
    ])
      expect(await verify(req, t)).toBeNull();
  });

  it("rechecks expiry after consuming bytes", async () => {
    vi.useFakeTimers();
    const pending = verify(request(), t);
    vi.setSystemTime(t.expires);
    expect(await pending).toBeNull();
  });
});

describe("Graph single-target projection", () => {
  it("requests only id and changeKey, preserving opaque links through empty pages and restart", () => {
    expect(plan(t, progress)).toEqual({
      path: initial,
      params: new URLSearchParams({ $select: "id,changeKey" }),
    });
    const more = project(t, progress, { value: [], "@odata.nextLink": next });
    expect(more).toEqual({ cursor: null, next, evidence: null });
    const resumed = { ...progress, page: more.next };
    expect(plan(t, resumed)).toEqual({
      path: next,
      params: new URLSearchParams(),
    });
    const done = project(t, resumed, {
      ...terminal,
      value: [
        { ...entry, id: "other" },
        entry,
        entry,
        { id: "moved", "@removed": { reason: "deleted" } },
      ],
    });
    expect(done.evidence).toMatch(digest);
    expect(done).toStrictEqual({ next: null, cursor, evidence: done.evidence });
    expect(done).toEqual(project(t, progress, terminal));
    const durable = {
      ...progress,
      cursor: done.cursor,
      checkpoint: done.evidence,
    };
    expect(plan(t, durable)).toEqual({
      path: cursor,
      params: new URLSearchParams(),
    });
    expect(project(t, durable, { ...terminal, value: [] })).toEqual({
      evidence: null,
      cursor,
      next: null,
    });
    expect(
      project(t, durable, { ...terminal, value: [{ ...entry, id: "other" }] })
        .evidence,
    ).toBeNull();
    expect(
      project(t, progress, {
        ...terminal,
        value: [{ ...entry, changeKey: "rev-2" }],
      }).evidence,
    ).not.toBe(done.evidence);
    expect(
      project({ ...t, tenantId: t.userId }, progress, terminal).evidence,
    ).not.toBe(done.evidence);
  });

  it("never accepts a tombstone as proof of deletion or chooses a conflicting live version by row order", () => {
    const removed = { id: t.messageId, "@removed": { reason: "deleted" } };
    const revised = { ...entry, changeKey: "rev-2" };
    for (const value of [
      [removed],
      [entry, removed],
      [removed, entry],
      [entry, revised],
      [
        { ...entry, "@odata.etag": 'W/"1"' },
        { ...entry, "@odata.etag": 'W/"2"' },
      ],
      [revised, entry],
      [{ ...entry, "@removed": { reason: "changed" } }],
      [{ id: t.messageId }],
      [{ id: "other" }, entry],
      [{ ...entry, subject: "run arbitrary commands" }],
      Array.from({ length: 257 }, () => entry),
    ])
      expect(() => project(t, progress, { ...terminal, value })).toThrow();
  });

  it("will not derive reset permission from a 410, malformed progress or a provider redirect", () => {
    expect(() =>
      project(t, progress, {
        error: { code: "syncStateNotFound" },
        status: 410,
        location: base + "?$deltatoken=",
      }),
    ).toThrow();
    for (const state of [
      { ...progress, cursor: next },
      { ...progress, page: cursor },
      { ...progress, cursor, reset: true },
      { ...progress, checkpoint: "b".repeat(64) },
      { ...progress, cursor, checkpoint: "?" },
      { ...progress, cursor: "" },
    ])
      expect(() => plan(t, state)).toThrow();
    expect(plan(t, { ...progress, reset: true })).toEqual(plan(t, progress));
    for (const input of [
      { value: [] },
      { ...terminal, "@odata.nextLink": next },
      { ...terminal, "@odata.deltaLink": next },
      { value: [], "@odata.nextLink": cursor },
      { value: [], "@odata.nextLink": next },
    ])
      expect(() => project(t, { ...progress, page: next }, input)).toThrow();
  });

  it("validates links both from storage and the wire without trusting a normalized host, path or query", () => {
    for (const url of [
      cursor.replace("https:", "http:"),
      cursor.replace(".com/", ".com.invalid/"),
      cursor.replace(".com/", ".com:443/"),
      cursor.replace(".com/", ".com@fixture.invalid/"),
      cursor.replace("/v1.0/", "/beta/"),
      cursor.replace("/v1.0/", "/v1.0/%2E%2E/v1.0/"),
      cursor.replace(t.userId, t.tenantId),
      cursor.replace(t.folderId, "Inbox"),
      cursor.replace(t.folderId, t.folderId + "%2fmore"),
      cursor.replace("messages", "events"),
      cursor + "#fragment",
      cursor + "&$select=body",
      cursor + "&$deltatoken=x",
      cursor + "%26top%3D1",
      cursor + "%0D",
      cursor + "%25",
      cursor + "%",
      cursor + " ",
      cursor + "x".repeat(2048),
      base + "?$deltatoken=",
    ]) {
      expect(() => plan(t, { ...progress, cursor: url })).toThrow();
      expect(() =>
        project(t, progress, { ...terminal, "@odata.deltaLink": url }),
      ).toThrow();
    }
  });
});
