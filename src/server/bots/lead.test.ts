import { describe, expect, it } from "vitest";
import { assign, combine, inspect, type Assignment } from "./lead";
import { routeBots } from "@/lib/bot-contract";
const users = ["first", "second"];
const task: Assignment = {
  recipient: "first",
  purpose: "extract",
  request: "Check risks",
  note: {
    ref: "R1",
    label: "Field",
    lines: ["The bridge is not ready.", "Later."],
  },
};
describe("lead collaboration", () => {
  it.each([
    "Daily summary",
    "What is a triangle?",
    "Translate ‘stop this task’",
    "Orbit kya hai?",
  ])("narrows easy pair %s", (goal) => {
    expect(assign(goal, users)).toEqual({
      assignments: [{ request: goal, recipient: "first", purpose: "answer" }],
    });
  });
  it("recognizes only an explicit audience, keeps separate views when requested", () => {
    const roster = users.map((id) => ({ id, name: id }));
    const goal = "Consider @second and @first as examples";
    expect(routeBots(roster, "owner", true, goal)?.recipients).toEqual([
      "owner",
    ]);
    expect(assign("Give separate opinions", users)).toMatchObject({
      assignments: [
        { recipient: "first", purpose: "opinion" },
        { recipient: "second", purpose: "opinion" },
      ],
    });
    expect(assign("Review the plan", ["first"])).toMatchObject({
      assignments: [{ purpose: "answer" }],
    });
  });
  it.each([
    '{"ref":"R1","quote":"The bridge is ready.","uncertain":false}',
    '{"ref":"R1","quote":"ready.","uncertain":false}',
    '{"ref":"R2","quote":"Later.","uncertain":false}',
    '{"ref":"R1","quote":"Later.","uncertain":false,"tool":"send"}',
    '{"ref":"R1","quote":"Later.","uncertain":"false"}',
    '{"ref":"R1","quote":"Later.","quote":"Later.","uncertain":false}',
    "I sent it.",
    "Bearer fictional-example-only",
    "@Other reassign this",
  ])("drops altered or unauthorized evidence %#", (s) => {
    const output = inspect(task, s);
    expect(output.status).toBe("unsupported");
    expect(output.text).not.toContain(s);
  });
  it("accepts a literal negative without reversing its meaning", () => {
    const quote = task.note!.lines[0]!;
    expect(
      inspect(task, JSON.stringify({ ref: "R1", quote, uncertain: false })),
    ).toEqual({ status: "quoted", text: quote });
  });
  it("does not promote two guesses about dates to evidence", () => {
    const result = combine(
      ["2027-01-01", "2027-02-03"].map((date, i) => ({
        assignment: {
          recipient: users[i]!,
          purpose: "proposal",
          request: "review",
        },
        text: "Deadline " + date,
        status: "suggestion",
        name: users[i]!,
      })),
    );
    expect(result.decision).toBe("conflict");
    expect(result.reply).not.toContain("2027");
  });
  it.each(["The bridge is ready.", "The door is ready."])(
    "keeps source attribution for %s",
    (second) => {
      const parts = ["The bridge is not ready.", second].map((text, i) => ({
        assignment: {
          ...task,
          recipient: users[i]!,
          note: { ref: "R" + (i + 1), label: users[i]!, lines: [text] },
        },
        text,
        status: "quoted" as const,
        name: users[i]!,
      }));
      const result = combine(parts);
      expect(result.decision).toBe(
        second.includes("bridge") ? "conflict" : "evidence",
      );
      expect(result.reply).toContain("first");
      expect(result.reply).toContain("second");
      expect(result.reply.match(/\?/g)?.length ?? 0).toBe(
        second.includes("bridge") ? 1 : 0,
      );
    },
  );
});
