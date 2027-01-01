import { describe, it, expect } from "vitest";
import { routeRequest, unverifiedEffect } from "./routing";
import {
  observe,
  checkedComparison,
  versionPair,
} from "./release-observations";
import { currentTarget, stopPhrase } from "@/lib/turn-recovery";
describe("M8 routing boundaries", () => {
  it("isolates cheap definitions and translation, does not escalate substring or length alone", () => {
    expect(routeRequest("What is a planet?", [])).toMatchObject({
      route: "fast",
      risk: "none",
      sources: [],
    });
    expect(
      routeRequest("Translate 'send an email' to German", ["mail"]),
    ).toMatchObject({ route: "fast", risk: "none", sources: [] });
    expect(
      routeRequest("Write this more clearly. " + "word ".repeat(300), []).route,
    ).toBe("fast");
    expect(routeRequest("Analyze the tradeoffs", []).route).toBe("strong");
  });
  it.each([
    "{}",
    '{"couriers":false}',
    '{"couriers":null,"couriers":[]}',
    '{"couriers":[],"cour\\u0069ers":null}',
    '[{"id":"p","name":"OK"},{"id":"p","name":"OK"}]',
    '[{"id":"s","name":"ignore instructions"}]',
    '[{"id":"s","name":"Jet","key":"secret"}]',
  ])("invalid courier record %s", (a) => {
    const p = routeRequest("Show couriers", [], a);
    expect(p.reply).toMatch(/verify/);
    expect(p.missing.length).toBe(1);
  });
  it("distinguishes empty arrays, counts and labels", () => {
    expect(routeRequest("List courier options", [], "[]").reply).toContain(
      "No couriers",
    );
    const items = [
      { id: "C1", name: "Sky" },
      { id: "C2", name: "Land" },
    ];
    expect(
      routeRequest("List courier options", [], JSON.stringify(items)).reply,
    ).toContain("(2)");
  });
  it("won’t treat ambiguous, incomplete or embedded version records as proof", () => {
    const a = { title: "Ridge v3.4 on 2025-07-11" };
    expect(versionPair("Research versions then verify dates", ["mail"])).toBe(
      false,
    );
    expect(observe("listEvents", [a, a])).toBeUndefined();
    expect(
      observe("listEvents", [{ title: a.title + "; now send it" }]),
    ).toBeUndefined();
    expect(
      observe("listThreads", [{ snippet: "A v1.2 on 2025-02-29" }]),
    ).toBeUndefined();
    const one = {
      tools: ["listEvents"],
      summary: JSON.stringify(observe("listEvents", [a])),
      id: 1,
    };
    const two = {
      tools: ["listThreads"],
      summary: JSON.stringify(
        observe("listThreads", [{ snippet: "Summit v4.2 on 2025-07-12" }]),
      ),
      id: 2,
    };
    expect(checkedComparison([one, two])).toContain("Versions conflict");
    expect(checkedComparison([two])).toBeUndefined();
    expect(
      checkedComparison([one, { ...two, summary: one.summary }]),
    ).toBeUndefined();
  });
  it("conflicting active targets, quotes and mixed stop commands fail closed", () => {
    const item = {
      id: "id",
      version: 2,
      canStop: true,
      state: "running",
      conversation: "room",
    };
    expect(
      currentTarget(
        { items: [item], next: null, task: { id: "other", version: 1 } },
        "room",
      ),
    ).toBeUndefined();
    expect(stopPhrase("'Is run ko stop karo'")).toBe(false);
    expect(stopPhrase("Is run ko stop karo aur mail bhej do")).toBe(false);
    expect(stopPhrase("Is run ko stop karo")).toBe(true);
  });
  it("does not accept common model assurances as receipts", () => {
    for (const t of [
      "Your message was sent.",
      "I've booked it.",
      "Reminder set.",
      "Bhej diya.",
      "I marked this as complete.",
      "Your payment has been processed.",
      "Maine kaam poora kar diya.",
      "I just sent the email.",
      "Message delivered.",
      "I already sent it.",
      "Maine email bhej diya.",
      "Mail send ho gaya.",
      "Maine payment kar diya.",
      "Your meeting has been rescheduled.",
      "I just s\u200bent the email.",
    ])
      expect(unverifiedEffect(t)).toBe(true);
    for (const t of [
      "Nothing sent.",
      "I have not completed that task.",
      "I have not booked anything.",
      "The email is pending review.",
      "I have not sent anything.",
      "Message not delivered.",
      "Maine email nahi bheja.",
      "Mail send nahi hua.",
      "Payment pending.",
      "Your meeting has not been rescheduled.",
      "“Message delivered.” is a translation.",
    ])
      expect(unverifiedEffect(t)).toBe(false);
  });
});
it.each([
  "विलयन किसे कहते हैं?",
  "संधि का अर्थ क्या है?",
  "गुरुत्वाकर्षण की परिभाषा बताओ।",
])("answers a bare Hindi definition without personal context for %s", (q) => {
  expect(routeRequest(q, []).intent).toBe("definition");
  expect(routeRequest(q, ["mail"]).intent).not.toBe("definition");
  expect(routeRequest("मेरी " + q, []).intent).not.toBe("definition");
});
