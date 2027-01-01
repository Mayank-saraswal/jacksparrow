import { expect, it } from "vitest";
import {
  wantsGraph,
  validateNodes,
  readGraph,
  makePlan,
  graphBudget,
} from "./workflow";
const node = (
  id: number,
  role: string,
  dependsOn: number[] = [],
  scope: string[] = [],
) => ({ id, role, dependsOn, scope, objective: "Find conflicts" });
const a = node(1, "analysis"),
  b = node(2, "synthesis", [1]),
  c = node(3, "verification", [2]);
it("sorts untrusted topology and keeps ordinary requests on the deterministic path", () => {
  expect(validateNodes({ nodes: [c, b, a] }, [])).toEqual([a, b, c]);
  expect(wantsGraph("Research my inbox in the background")).toBe(false);
  expect(wantsGraph("Plan banao aur compare karo, phir verify karo")).toBe(
    true,
  );
});
it.each([
  ["cycle", [{ ...a, dependsOn: [2] }, b, c]],
  ["missing", [a, { ...b, dependsOn: [7] }, c]],
  ["duplicate", [a, a, b, c]],
  ["duplicate edge", [a, { ...b, dependsOn: [1, 1] }, c]],
  ["dangling", [a, node(4, "analysis"), b, c]],
  ["delegation", [node(1, "planner"), b, c]],
  ["scope injection", [node(1, "reader", [], ["mail"]), b, c]],
  ["extra grant", [{ ...a, tool: "sendEmail" }, b, c]],
  ["no verification", [a, b, node(3, "analysis", [2])]],
  [
    "depth",
    [
      a,
      ...[2, 3, 4, 5].map((i) => node(i, "analysis", [i - 1])),
      node(6, "synthesis", [5]),
      node(7, "verification", [6]),
    ],
  ],
  [
    "fanout",
    [
      a,
      ...[2, 3, 4, 5].map((i) => node(i, "analysis", [1])),
      node(6, "analysis", [1, 2]),
      node(7, "synthesis", [3, 4, 5, 6]),
      node(8, "verification", [7]),
    ],
  ],
  ["unbounded context", [{ ...a, objective: "x".repeat(301) }, b, c]],
] as const)("rejects %s", (_, nodes) =>
  expect(() => validateNodes({ nodes }, [])).toThrow(),
);
it("binds a receipt to its task, tenant, revision, ordered evidence and budget", () => {
  const task = {
    id: "one",
    userId: "u",
    workspace: "w",
    goal: "compare",
    budget: graphBudget,
    attempts: 1,
  };
  const scope = {
    plan: makePlan(task, [], {}),
    sources: [],
    accounts: {},
    steps: 1,
    progress: 0,
  };
  const state = (s: unknown, attempts: number, changes = {}) =>
    readGraph({ ...task, attempts, scope: s, ...changes }, [], () => undefined);
  const first = state(scope, 1);
  const plan = first.planned({ nodes: [a, b, c] });
  const receipt = {
    ...scope,
    ...state({ ...scope, ...plan }, 2).complete("evidence", []),
  };
  expect(state(receipt, 3).child.role).toBe("synthesis");
  for (const change of [
    { id: "two" },
    { workspace: null },
    { userId: "other" },
    { goal: "different" },
    { budget: 200 },
    { attempts: 2 },
  ])
    expect(() => state(receipt, 3, change)).toThrow();
  expect(() =>
    state({ ...receipt, plan: { ...receipt.plan, revision: 2 } }, 3),
  ).toThrow();
  expect(() =>
    state(
      { ...receipt, notes: [{ ...receipt.notes[0], summary: "altered" }] },
      3,
    ),
  ).toThrow();
  expect(() => state(receipt, graphBudget + 1)).toThrow();
});
