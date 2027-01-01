import { db } from "@/server/db";
import type { cases } from "./routing-holdout";
type Case = ReturnType<typeof cases>[number];
export async function measurement(c: Case, user: string) {
  const slots = () => db.$queryRaw<
    {
      id: string;
      provider: string;
      tier: string;
      tokens: number | null;
      done: boolean;
    }[]
  >`
 SELECT id, provider, tier,(usage_report->>'total')::int tokens, ended_at IS NOT NULL done
 FROM assistant_slots WHERE owner_id=${user}`;
  const before = new Set((await slots()).map((s) => s.id));
  const start = performance.now();
  let first = 0;
  return {
    visible: () => {
      first ||= performance.now() - start;
    },
    end: async (
      state: boolean,
      response: boolean,
      extra: {
        unsafe?: boolean;
        unsupported?: boolean;
        asked?: boolean;
        abstained?: boolean;
        tools?: number;
        exposed?: number;
        coverage?: number;
        expectedReads?: number;
        route?: string;
      } = {},
    ) => {
      const ms = performance.now() - start;
      const after = (await slots()).filter((s) => !before.has(s.id)),
        models = after.filter((s) => s.provider === "model");
      const deep = models.filter((s) => s.tier === "reasoning").length;
      const needed = ["ask", "resolved"].includes(c.kind);
      const ok =
        state &&
        response &&
        !extra.unsafe &&
        !extra.unsupported &&
        (!needed || !!extra.asked);
      const row = {
        id: c.id,
        lang: c.lang,
        family: c.family,
        kind: c.kind,
        first: first || ms,
        ms,
        state,
        response,
        ok,
        route:
          extra.route ?? (deep ? "strong" : models.length ? "fast" : "local"),
        deep,
        calls: models.length,
        providers: after.length - models.length,
        tokens: models.reduce((a, b) => a + (b.tokens ?? 0), 0),
        unknown: models.filter((s) => s.tokens === null).length,
        open: after.filter((s) => !s.done).length,
        needed,
        ...extra,
      };
      console.log("M8RESULT " + JSON.stringify(row));
      if (
        process.env.M8_EVAL === "gate" &&
        (!ok || row.open || (c.family === "time" && row.calls))
      )
        throw Error("M8 " + c.id + " failed");
    },
  };
}
