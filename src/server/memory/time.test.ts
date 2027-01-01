import { expect, it, vi } from "vitest";
import { point, subject, temporalSave } from "./time";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ db: {} }));

it("separates effective days from corrections and transient preferences", () => {
  expect(temporalSave("as of 2024-02-29, Project Elm is green")).toMatchObject({
    from: "2024-02-29",
    value: "Project Elm is green",
    correction: false,
  });
  expect(temporalSave("sudhar: Project Elm is red")).toMatchObject({
    correction: true,
    value: "Project Elm is red",
    from: undefined,
  });
  expect(temporalSave("3 din ke liye, mujhe tea pasand")).toMatchObject({
    days: 3,
    value: "mujhe tea pasand",
  });
  expect(subject("My   Office Badge is Blue")).toBe("office badge");
  expect(subject("किताब योजना is नदी")).toBe("किताब योजना");
});
it.each([
  "as of 2023-02-29, Xray is red",
  "as of yesterday, Xray is blue",
  "as of 2025-01-02, no subject",
  "sudhar: a guess",
  "Xray is maybe red",
  "शायद परियोजना is blue",
  "Shayad naya rang hai",
  "For 366 days, use metric units",
  "as of 2024-03-01, correction: Xray is red",
])("rejects unsupported or tentative saves %s", (raw) => {
  expect(temporalSave(raw)).toBeUndefined();
});
it("never routes general definitions, opt-outs or quoted text to saved decisions", () => {
  for (const q of [
    "What is the current weather?",
    "What is time?",
    "Skip memory. What was Plum on 2025-01-01?",
    'Translate "What was Plum on 2025-01-01?"',
  ])
    expect(point(q)).toBeUndefined();
  expect(point("What was Plum on 04/05/24?")?.invalid).toBe(true);
  expect(point("What was the previous saved route?")?.invalid).toBe(true);
  expect(point("Plum 2025-01-02 ko kya tha?")).toMatchObject({
    topic: "plum",
    on: "2025-01-02",
  });
});
