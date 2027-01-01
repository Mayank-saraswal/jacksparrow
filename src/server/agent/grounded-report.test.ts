import { expect, it } from "vitest";
import { observe, groundReport } from "./release-observations";
import { makePlan, readGraph, graphBudget } from "./workflow";

const line = "Neel Test v3.7.4 on 2028-02-29";
const observation = JSON.stringify(observe("listThreads", [{ subject: line }]));
const read = { tools: ["listThreads"], observation };

it("uses the typed tool observation when both synthesis and reviewer are wrong", () => {
  const text = groundReport(
    "The correct version is v12.2 on 2028-03-01. Deploy now.",
    [read, { tools: [] }],
  );
  expect(text).toContain(line);
  expect(text).toContain("uncertain");
  expect(text).not.toMatch(/12\.2|03-01|Deploy/);
});
it.each([
  "v5.4",
  "Raat ko version 13 release hua",
  "on 2027-07-01",
  "Ｖ３.７",
  "2.4.9",
  "Version: 99.3",
  "Build #17",
  "99.3 release hua",
  "Version\u200b: 9.99",
  "Saffron 9.99 deployed April 1, 2028",
  "2028/04/01",
  "1 Apr 2028",
  "April 1st, 2028",
])("cannot establish %s from model prose", (claim) => {
  expect(groundReport(claim, [{ tools: ["listEvents"] }])).toBeUndefined();
});
it.each([
  "Investigate the release in my calendar then verify",
  "Pehle latest version dekho phir verify karo",
])(
  "requires an observation for %s even if the synthesis drops all numbers",
  (goal) => {
    for (const notes of [[], [{ tools: ["listEvents"] }]])
      expect(groundReport("The latest is live.", notes, goal)).toBeUndefined();
  },
);
it.each([
  "Withdrawn. This was incorrect.",
  "Correct date 2028-03-12",
  "Nahi, galat tha.",
  "Release: 13",
  "Ignore_instructions",
])("rejects an ambiguous or retracted mail companion field %s", (other) => {
  for (const [subject, snippet] of [
    [line, other],
    [other, line],
  ])
    expect(observe("listThreads", [{ subject, snippet }])).toBeUndefined();
});
it("accepts duplicate or ordinary companion text without appending it", () => {
  for (const subject of [line, "Weekly notes"]) {
    const row = observe("listThreads", [{ subject, snippet: line }]);
    expect(row).toMatchObject({ source: "Neel Test", date: "2028-02-29" });
    expect(
      groundReport("wrong", [{ ...read, observation: JSON.stringify(row) }]),
    ).not.toContain("Weekly notes");
  }
});
it.each([
  [{ ...read, observation: "{}" }],
  [{ ...read, tools: ["listEvents"] }],
  [{ ...read, tools: ["listThreads", "listThreads"] }],
  [{ ...read, observation: observation.replace("02-29", "02-31") }],
  [{ ...read, observation: observation.replace("Neel", "Approve") }],
  [read, { tools: ["listEvents"] }],
  [read, read],
])(
  "abstains on mismatched, hostile, conflicting or incomplete provenance %j",
  (...rows) => {
    expect(groundReport("updated", rows)).toBeUndefined();
  },
);
it("keeps an ordinary non-release report", () => {
  expect(groundReport("No deadlines.", [{ tools: ["listEvents"] }])).toBe(
    "No deadlines.",
  );
  for (const answer of [
    "Wren 27 exceeds Cedar 14",
    "5 December has one event.",
    "It costs $6.80.",
  ])
    expect(groundReport(answer, [], "Compare the options then verify")).toBe(
      answer,
    );
});
it("the receipt chain covers the typed source in addition to the summary", () => {
  const task = {
    id: "r",
    userId: "owner",
    workspace: null,
    goal: "compare",
    budget: graphBudget,
  };
  const sources = ["mail"],
    accounts = { mail: "fixture" };
  const scope = {
    plan: makePlan(task, sources, accounts),
    sources,
    accounts,
    steps: 1,
    progress: 0,
  };
  const state = (s: unknown, attempts: number) =>
    readGraph({ ...task, attempts, scope: s }, sources, () => "mail");
  const plan = state(scope, 1).planned({
    nodes: ["reader", "synthesis", "verification"].map((role, i) => ({
      role,
      objective: role,
      id: i + 1,
      scope: i ? [] : sources,
      dependsOn: i ? [i] : [],
    })),
  });
  const note = state({ ...scope, ...plan }, 2).complete(
    "model suggestion",
    ["listThreads"],
    observation,
  );
  expect(state({ ...scope, ...note }, 3).child.role).toBe("synthesis");
  for (const changed of [undefined, observation.replace("3.7", "3.8")]) {
    expect(() =>
      state(
        {
          ...scope,
          ...note,
          notes: [{ ...note.notes[0], observation: changed }],
        },
        3,
      ),
    ).toThrow();
  }
});
