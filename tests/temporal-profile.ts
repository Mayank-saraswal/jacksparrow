import { vi, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { Prisma } from "../generated/prisma";
import { db } from "@/server/db";
import { recall } from "@/server/memory/recall";
import { editMemory } from "@/server/memory/records";
import { drainMemory } from "@/server/memory/enrich";
import { embedText } from "@/server/embeddings";
import * as models from "@/server/models";
import { fixtureVector } from "./memory-fixtures";

export function temporalProfile() {
  if (!process.env.M10_PROFILE) return;
  it("M10 storage profile on fresh local DB", async () => {
    const s = { userId: randomUUID(), workspace: null };
    const embed = vi
      .mocked(embedText)
      .mockClear()
      .mockImplementation(async (q) => fixtureVector(q));
    await db.user.create({ data: { id: s.userId } });
    for (let i = 0; i < 32; i++)
      await editMemory(s, {
        kind: "fact",
        semantic: true,
        text: i ? "Folder " + i + " is sealed" : "Commute is by rail",
      });
    await db.assistantMemory.createMany({
      data: Array.from({ length: 468 }, (_, i) => ({
        source: "manual",
        userId: s.userId,
        kind: "fact",
        text: "Distractor " + i,
      })),
    });
    const begin = performance.now(),
      completed = [];
    for (let i = 0; i < 4; i++) completed.push(await drainMemory());
    const ms = performance.now() - begin;
    expect(completed.every((c) => c.claimed === 8 && c.completed === 8)).toBe(
      true,
    );
    expect(await drainMemory()).toEqual({ claimed: 0, completed: 0 });
    expect(embed).toHaveBeenCalledTimes(32);
    const unavailable = vi
      .spyOn(models, "aiAvailable", "get")
      .mockReturnValue(false);
    try {
      expect(await recall(s, "Commute and distance")).toHaveLength(1);
      expect(await recall(s, "How do I travel to work?")).toHaveLength(0);
      expect(embed).toHaveBeenCalledTimes(32);
    } finally {
      unavailable.mockRestore();
    }
    // Preserve the interactive transaction for the pre-embedding consent read.
    const original = db.$queryRaw;
    const sqls: Prisma.Sql[] = [];
    const capture = vi
      .spyOn(db, "$queryRaw")
      .mockImplementation(function (this: typeof db, sql, ...args) {
        const statement = "strings" in sql ? sql : Prisma.sql(sql, ...args);
        if (statement.text.includes("WITH scoped AS")) sqls.push(statement);
        return original.call(this, sql, ...args);
      });
    try {
      expect(
        await recall(s, "What is the current saved Commute?"),
      ).toHaveLength(1);
      expect(await recall(s, "How do I travel to work?")).toHaveLength(1);
    } finally {
      capture.mockRestore();
    }
    expect(
      sqls.map((sql) =>
        sql.text.includes("SELECT 1 FROM usable WHERE ready LIMIT")
          ? "consent"
          : sql.text.includes("scores AS")
            ? "rank"
            : "exact",
      ),
    ).toEqual(["exact", "rank", "consent", "rank"]);
    const profiles = [];
    for (const sql of sqls) {
      const plan = await db.$queryRaw<
        { "QUERY PLAN": Record<string, unknown>[] }[]
      >`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${sql}`;
      const info = plan[0]!["QUERY PLAN"][0]!;
      const root = info.Plan as Record<string, number>;
      const indexes = [
        ...new Set(
          [...JSON.stringify(root).matchAll(/"Index Name":"([^"]+)"/g)].map(
            (m) => m[1],
          ),
        ),
      ];
      profiles.push({
        indexes,
        ms: info["Execution Time"],
        planning: info["Planning Time"],
        hits: root["Shared Hit Blocks"],
        reads: root["Shared Read Blocks"],
      });
    }
    console.log(
      "M10PROFILE",
      JSON.stringify({
        profiles,
        ms,
        completed,
        embeds: embed.mock.calls.length,
      }),
    );
  }, 120000);
}
