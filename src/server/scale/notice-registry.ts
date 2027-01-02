import "server-only";
import * as github from "./github-notice";
import * as graph from "./graph-notice";
import * as calendar from "./calendar-notice";
import {
  noticeHash,
  type Notice,
  type FeedPage,
  type Progress,
  type ReadPlan,
} from "./notice-contract";

type Plugin = "googlecalendar" | "github" | "outlook";
type Fixture<T> = Readonly<{
  trust: T;
  owner: string;
  account: string;
  binding: string;
  grant: string;
  revision: string;
  allowReset: boolean;
  read: (
    input: ReadPlan & { accountId: string; signal: AbortSignal },
  ) => Promise<Response>;
}>;
type Adapter<T> = {
  policy: (t: T) => string;
  identity: (t: T) => string;
  verify: (r: Request, t: T) => Promise<Notice | null>;
  plan: (t: T, p: Progress) => ReadPlan;
  project: (t: T, p: Progress, data: unknown) => FeedPage;
};
export type Reader = Readonly<
  Omit<Fixture<never>, "trust"> & {
    id: string;
    plugin: Plugin;
    expires: number;
    channel: string;
    credential: string;
    pending?: string;
    verify: (r: Request) => Promise<Notice | null>;
    plan: (p: Progress) => ReadPlan;
    project: (p: Progress, data: unknown) => FeedPage;
  }
>;

const routes = new Map<string, Reader>();
export const readsEnabled = () =>
  process.env.NODE_ENV === "test" &&
  process.env.HEDWIGS_SIGNED_EVENTS === "1" &&
  !process.env.VERCEL &&
  !process.env.RAILWAY_ENVIRONMENT;
export const activeReaders = () => readsEnabled() && routes.size > 0;
export function readers() {
  return activeReaders() ? [...routes.values()] : [];
}
export function current(f: Reader) {
  return f.expires > Date.now() && readers().includes(f);
}

// Models a trusted control-plane receipt. No discovery from inbound data,
// enrollment HTTP API, live client or environment secret. One fixed route
// per owner/provider in the simulator, including the consent revision.
function install<T extends { endpoint: string; expires: number }>(
  plugin: Plugin,
  path: string,
  adapter: Adapter<T>,
  fixture: Fixture<T>,
  credential: string,
  pending?: string,
) {
  const { trust, ...source } = fixture;
  const t = Object.freeze({ ...trust });
  const key = t.endpoint;
  if (
    !readsEnabled() ||
    routes.size >= 128 ||
    routes.has(key) ||
    t.expires <= Date.now() ||
    !/^https:\/\/[a-z0-9-]+\.invalid$/.test(new URL(key).origin) ||
    key !== new URL(key).origin + "/api/webhooks/" + path ||
    !source.owner ||
    !source.account ||
    !source.binding ||
    !/^[0-9a-f]{64}$/.test(source.grant) ||
    typeof source.allowReset !== "boolean" ||
    !/^[a-zA-Z0-9-]{1,64}$/.test(source.revision)
  )
    throw Error("Unavailable registration");
  const channel = adapter.identity(t);
  const id = noticeHash(
    "connector.read/v1",
    plugin,
    source.owner,
    source.account,
    source.binding,
    source.grant,
    source.revision,
    String(source.allowReset),
    adapter.policy(t),
  );
  const f: Reader = Object.freeze({
    owner: source.owner,
    account: source.account,
    binding: source.binding,
    grant: source.grant,
    allowReset: source.allowReset,
    revision: source.revision,
    read: source.read,
    id,
    plugin,
    channel,
    credential,
    ...(pending ? { pending } : {}),
    expires: t.expires,
    verify: (r: Request) => adapter.verify(r, t),
    plan: (p: Progress) => adapter.plan(t, p),
    project: (p: Progress, data: unknown) => adapter.project(t, p, data),
  });
  routes.set(key, f);
  return {
    reader: f,
    close() {
      if (routes.get(key) === f) routes.delete(key);
    },
  };
}
// The resource ID is only learned from the trusted watch response. Pin
// everything else before registration and consume this intent exactly once.
export type CalendarIntent = Fixture<Omit<calendar.Trust, "resource">>;
export function registration(f: CalendarIntent) {
  const t = { ...f.trust, resource: "pending" };
  if (
    !readsEnabled() ||
    !/^https:\/\/[a-z0-9-]+\.invalid\/api\/webhooks\/calendar$/.test(
      t.endpoint,
    ) ||
    t.expires <= Date.now() ||
    t.expires > Date.now() + 7 * 86400000 ||
    typeof f.allowReset !== "boolean"
  )
    throw Error("Unavailable intent");
  const pending = noticeHash(
    "calendar.pending/v1",
    f.owner,
    f.account,
    f.grant,
    f.binding,
    f.revision,
    String(f.allowReset),
    calendar.policy(t),
  );
  return { pending, channel: calendar.identity(t), credential: t.tokenHash };
}
export const installCalendar = (f: Fixture<calendar.Trust>) =>
  install(
    "googlecalendar",
    "calendar",
    calendar,
    f,
    f.trust.tokenHash,
    registration(f).pending,
  );

export const installGitHub = (f: Fixture<github.Trust>) => {
  if (f.allowReset) throw Error("No reset for pull reads");
  return install(
    "github",
    "github",
    github,
    f,
    noticeHash("github.credential/v1", f.trust.secret),
  );
};

export const installGraph = (f: Fixture<graph.Trust>) =>
  install("outlook", "outlook", graph, f, f.trust.clientStateHash);

function result(status: number) {
  return new Response(null, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
export async function intake(plugin: Plugin, r: Request) {
  if (!activeReaders()) return result(503);
  // Local endpoint configuration is the only lookup before verification.
  const f = routes.get(r.url);
  if (f?.plugin !== plugin) return result(401);
  try {
    const proof = await f.verify(r);
    if (!proof || !current(f)) return result(401);
    const { accept } = await import("./notice-engine");
    return result(await accept(f, proof));
  } catch {
    return result(503);
  }
}
