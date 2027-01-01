import { temporalProfile } from "./temporal-profile";
import { it, vi, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { notes, score, kind, fixtureVector } from "./memory-fixtures";
import { db } from "@/server/db";
import { personalRecall, omitMemory } from "@/server/agent/recall";
import { recall } from "@/server/memory/recall";
import { editMemory } from "@/server/memory/records";
import { enrich } from "@/server/memory/enrich";
import { embedText } from "@/server/embeddings";
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => {
  const url = process.env.TEST_DATABASE_URL!;
  if (!/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(url))
    throw Error("fixture only");
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  return { env: { NODE_ENV: "test", OPENAI_API_KEY: "fixture" } };
});
vi.mock("@/server/embeddings", () => ({ embedText: vi.fn() }));
temporalProfile();
it("memory V2 held-out evidence selection on PostgreSQL and pgvector", async () => {
  const userId = randomUUID(),
    foreign = randomUUID(),
    s = { userId, workspace: null };
  const embedding = vi
    .mocked(embedText)
    .mockImplementation(async (q) => fixtureVector(q));
  await db.user.createMany({ data: [{ id: userId }, { id: foreign }] });
  await db.assistantMemory.createMany({
    data: [
      ...notes.map((text, i) => ({
        text,
        userId,
        source: "settings",
        kind: kind(i),
      })),
      ...Array.from({ length: 250 }, (_, i) => ({
        userId,
        text: "Unrelated detail " + i,
        source: "manual",
        kind: "fact",
      })),
      {
        userId: foreign,
        text: "Tenant marker",
        source: "settings",
        kind: "fact",
      },
    ],
  });
  const legacy = await score(async (q) =>
    omitMemory.test(q)
      ? []
      : (await personalRecall(userId, q)).map((r) => r.text),
  );
  const rows = await db.assistantMemory.findMany({
    where: { userId, source: "settings" },
  });
  for (const { id, kind, text } of rows) {
    const i = notes.indexOf(text);
    if (i === 14) continue; // simulate a poisoned legacy row
    await editMemory(s, {
      id,
      text,
      kind,
      semantic: true,
      candidate: i === 13,
    });
    if (i === 12) {
      await db.$executeRaw`UPDATE memory_index SET expires_at=now() WHERE id=${id}`;
      continue;
    }
    const [claim] = await db.$queryRaw<
      { lease: string }[]
    >`UPDATE memory_index SET job='claimed',due=now()+interval '1 minute',attempt=1 WHERE id=${id} RETURNING due::text AS lease`;
    expect(
      await enrich({ id, version: 1, attempt: 1, lease: claim!.lease }),
    ).toBe(1);
  }
  const deferred = embedding.mock.calls.length;
  const run = async (mode: "lexical" | "hybrid" | "selective") => {
    embedding.mockClear();
    let contextBytes = 0;
    const report = await score(async (q) => {
      const results = await recall(s, q, mode);
      contextBytes += Buffer.byteLength(JSON.stringify(results));
      return results.map((r) => r.text);
    });
    return { ...report, contextBytes, calls: embedding.mock.calls.length };
  };
  const off = await score(async () => []),
    lexical = await run("lexical"),
    hybrid = await run("hybrid"),
    selective = await run("selective");
  console.log(
    "MEMORY_EVAL",
    JSON.stringify({ legacy, off, lexical, hybrid, selective, deferred }),
  );
  expect(legacy.exact).toBe(20);
  expect(lexical.calls).toBe(0);
  expect(hybrid.calls).toBeGreaterThan(0);
  expect(hybrid.exact).toBeGreaterThanOrEqual(lexical.exact);
  expect(selective.exact).toBe(30);
  expect(selective.samples.map((r) => r.ids.slice().sort())).toEqual(
    hybrid.samples.map((r) => r.ids.slice().sort()),
  );
  expect(selective.calls).toBeLessThan(hybrid.calls);
  for (const report of [lexical, hybrid, selective]) {
    expect(report.abstentions).toBe(report.negatives);
    expect(
      report.samples
        .flatMap((x) => x.ids)
        .some((i) => [4, 5, 12, 13, 14].includes(i)),
    ).toBe(false);
  }
  await db.$disconnect();
}, 60000);
