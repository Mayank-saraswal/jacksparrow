import { expect, it, vi } from "vitest";
import { Client } from "pg";
import { subscribe } from "@/server/live";

const fixture = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(url)
  )
    throw Error("Disposable loopback db required");
  return { url, app: "release_" + crypto.randomUUID() };
});
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: { DIRECT_URL: fixture.url + "?application_name=" + fixture.app },
}));

it("M12 real LISTEN loss refreshes subscribers, discards malformed hints and tears down on unsubscribe", async () => {
  const control = new Client({ connectionString: fixture.url });
  await control.connect();
  const tag = crypto.randomUUID();
  const seen: string[] = [];
  const owner = (id: string | null, type: string) => {
    if (!id || id === tag) seen.push(type);
  };
  const clients = () =>
    control.query<{ pid: number }>(
      "SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND application_name=$1 AND query='LISTEN hedwigs_changes'",
      [fixture.app],
    );
  const until = (fn: () => unknown) =>
    vi.waitFor(fn, { timeout: 7000, interval: 40 });
  const stop = subscribe(owner);
  try {
    await until(() => expect(seen).toEqual(["refresh"]));
    const [{ pid }] = (await clients()).rows as [{ pid: number }];
    const lost = await control.query(
      "SELECT pg_terminate_backend(pid) AS killed FROM pg_stat_activity WHERE datname=current_database() AND application_name=$1 AND pid=$2 AND query='LISTEN hedwigs_changes'",
      [fixture.app, pid],
    );
    expect(lost.rows).toEqual([{ killed: true }]);
    await until(() => expect(seen).toEqual(["refresh", "refresh"]));
    const replacement = (await clients()).rows;
    expect(replacement).toHaveLength(1);
    expect(replacement[0]?.pid).not.toEqual(pid);
    for (const type of ["invalid", "turn"])
      await control.query("SELECT pg_notify('hedwigs_changes',$1)", [
        JSON.stringify({ owner: tag, type }),
      ]);
    await until(() => expect(seen).toEqual(["refresh", "refresh", "turn"]));
    stop();
    await until(async () => expect((await clients()).rows).toHaveLength(0));
  } finally {
    stop();
    await control.end();
  }
}, 16000);
