import { expect, it, vi } from "vitest";
import {
  Gap,
  inspectThread,
  Oversize,
  readJson,
  type Target,
} from "./mail-reader";

vi.mock("server-only", () => ({}));
// Unit fixtures need equality only. The persisted cursor and its real digest
// are tested in the PostgreSQL restart case.
vi.mock("./intent", () => ({ hash: (x: unknown) => JSON.stringify(x) }));

const target: Target = {
  id: "watch",
  version: 1,
  thread: "selected",
  position: 0,
  batch: null,
  failures: 0,
  since: new Date("2021-01-01"),
};
const m = {
  id: "one",
  threadId: "selected",
  labelIds: ["INBOX"],
  internalDate: "1700000000000",
  payload: { headers: [{ name: "From", value: "one@example.test" }] },
};

it("caps streamed Gmail bytes without relying on a content length or JS string length", async () => {
  const overflow = new Response(
    new ReadableStream({
      start(c) {
        const half = new Uint8Array(262144).fill(32);
        c.enqueue(half);
        c.enqueue(half);
        c.enqueue(new TextEncoder().encode("1"));
        c.close();
      },
    }),
  );
  await expect(readJson(overflow)).rejects.toBeInstanceOf(Oversize);
  expect(await readJson(new Response(" ".repeat(524287) + "1"))).toBe(1);
});

it("uses an ID-only thread index then a scoped detail and never claims a zero-budget page", async () => {
  const seen: string[] = [];
  const read = async (path: string, p: URLSearchParams) => {
    seen.push(path + " " + p.get("format"));
    expect(p.has("q")).toBe(false);
    if (path === "messages/one") return m;
    if (p.get("format") === "metadata") throw new Oversize();
    return { id: "selected", messages: [{ id: m.id, labelIds: m.labelIds }] };
  };
  const accept = vi.fn(async () => 1);
  await expect(inspectThread(target, read, 1, accept)).rejects.toBeInstanceOf(
    Gap,
  );
  expect(accept).not.toHaveBeenCalled();
  seen.length = 0;
  expect(await inspectThread(target, read, 3, accept)).toEqual({
    position: 0,
    batch: null,
  });
  expect(seen).toEqual([
    "threads/selected metadata",
    "threads/selected minimal",
    "messages/one metadata",
  ]);
  expect(accept).toHaveBeenCalledTimes(1);
});

it.each([
  ["duplicate message", [m, m]],
  ["another thread", [{ ...m, threadId: "different" }]],
  ["missing date on both reads", [{ ...m, internalDate: undefined }]],
  [
    "ambiguous alternative",
    [
      {
        ...m,
        payload: {
          headers: [
            ...m.payload.headers,
            { name: "Content-Type", value: "multipart/alternative" },
          ],
        },
      },
    ],
  ],
  ["future arrival", [{ ...m, internalDate: "9999999999999" }]],
  [
    "excessive thread",
    Array.from({ length: 501 }, (_, i) => ({ ...m, id: "mail" + i })),
  ],
] as const)("fails closed on %s", async (_, messages) => {
  const accept = vi.fn(async () => 1);
  await expect(
    inspectThread(
      target,
      async (path) =>
        path.startsWith("messages/")
          ? messages[0]
          : { id: "selected", messages },
      4,
      accept,
    ),
  ).rejects.toThrow();
  expect(accept).not.toHaveBeenCalled();
});

it("restarts a changed index instead of skipping an inserted earlier candidate", async () => {
  const accept = vi.fn(async () => 1);
  const read = async (path: string) =>
    path.startsWith("messages/")
      ? m
      : {
          id: "selected",
          messages: [
            { id: "one", labelIds: m.labelIds },
            { id: "two", labelIds: m.labelIds },
          ],
        };
  const checkpoint = await inspectThread(target, read, 1, async () => 0);
  expect(checkpoint.position).toBe(1);
  await inspectThread(
    { ...target, ...checkpoint },
    async () => ({ id: "selected", messages: [{ ...m, id: "first" }, m] }),
    1,
    accept,
  );
  expect(accept).toHaveBeenCalledWith(
    expect.objectContaining({ messageId: "first" }),
  );
});
