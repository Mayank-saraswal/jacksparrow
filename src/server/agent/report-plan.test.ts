import { expect, it } from "vitest";
import { compilePlan, workerStep } from "./report-plan";
it("limits fanout and rejects altered dependencies or misleading progress", () => {
  const sources = ["mail", "googlecalendar", "github", "slack"];
  const plan = compilePlan(sources, 3);
  expect(plan.steps).toHaveLength(4);
  expect(plan.steps.at(-1)?.dependsOn).toEqual([1, 2, 3]);
  expect(workerStep({ sources, plan })).toMatchObject({
    revision: 3,
    id: 1,
    scope: ["mail"],
  });
  expect(() => workerStep({ sources, plan, progress: 1 })).toThrow();
  plan.steps[0]!.scope.push("unexpected");
  expect(() => workerStep({ sources, plan })).toThrow();
});
