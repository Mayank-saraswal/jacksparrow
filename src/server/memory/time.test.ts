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
it.each([
  "2023-12-31 को औज़ार योजना का नाम क्या था?",
  "२०२३-१२-३१ को औज़ार योजना का निर्णय क्या था?",
  "औज़ार योजना 2023-12-31 को क्या थी?",
])("binds Devanagari date questions to an exact effective day (%s)", (q) => {
  expect(point(q)).toMatchObject({
    topic: subject("औज़ार योजना is bronze"),
    on: "2023-12-31",
    invalid: false,
  });
});
it.each(["01/07/23", "३०/०४/२४", "2023-02-29", "2099-10-20", "2024.01.07"])(
  "never falls through to a present-day decision for %s",
  (d) => {
    expect(point(d + " को आसमान योजना का फैसला क्या था?")?.invalid).toBe(true);
  },
);
it("does not bind a translation, opt-out or general date to private recall", () => {
  for (const q of [
    'Translate "2022-10-10 को आसमान योजना का नाम क्या था?"',
    "Skip memory. 2022-10-10 को आसमान योजना का नाम क्या था?",
    "2022-10-10 को किससे मिलना है?",
  ])
    expect(point(q)).toBeUndefined();
});
it.each([
  ["What was my saved origami theme on 2023-01-19?", "origami theme"],
  ["2023-01-19 ko peepal album ka saved rang kya tha?", "peepal album rang"],
  ["2023-01-19 को Orion का रंग क्या था?", "orion रंग"],
  ["2023-01-19 को Orion का कौन सा रंग था?", "orion रंग"],
  ["2023-01-19 को Orion की स्थिति क्या थी?", "orion स्थिति"],
  ["2023-01-19 को लोक संग्रह का आकार क्या था?", "लोक संग्रह आकार"],
])(
  "isolates grammatical markers from a saved attribute (%s)",
  (text, topic) => {
    expect(point(text)).toMatchObject({
      topic,
      on: "2023-01-19",
      invalid: false,
    });
  },
);
