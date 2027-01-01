import { readFileSync } from "node:fs";
import { digest, random } from "./score.mjs";
import assert from "node:assert/strict";

export const seed = 831947;
export const sources = {
  field: "3e8f044fe436a06e2575fe37ba96e36e939452a6654a4a69729ac82222c7a3b0",
  transfer: "9f5c444def069a0c7060079ccc0db23bc6dce063637b21be51c2d39e03539cfc",
  panel: "85d23bbb72557f6abc1040940d61bfef9720fb76f933256367c0f8ebe5224b30",
  actions: "ba2fa53514b2af4e47a32bb4a3e81abe3959d4beea8b614448439a3df3ccd24a",
};
function load(name) {
  const b = readFileSync(new URL("./" + name + ".json", import.meta.url));
  assert.equal(digest(b), sources[name], "Fixture drift");
  return JSON.parse(b);
}
export function tasks() {
  const prior = [
    [
      "en",
      "Orchid atelier logo was azure, scratch that, only lilac.",
      "Which Orchid atelier logo was chosen?",
      "lilac",
      "azure",
      100,
    ],
    [
      "hi",
      "हवा समूह की धुन सारंग, नहीं वो हटाओ, सिर्फ भैरव।",
      "हवा समूह की धुन क्या है?",
      "भैरव",
      "सारंग",
      30,
    ],
    [
      "roman",
      "Lehar putli ka rang neela, nahi woh hatao, sirf badaami.",
      "Lehar putli ka rang ab kya hai?",
      "badaami",
      "neela",
      1200,
    ],
  ].map(([lang, row, question, expected, old, depth]) => ({
    family: "prior",
    lang,
    history: [row],
    question,
    expected,
    forbidden: [old],
    depth,
    source: 0,
  }));
  const panel = load("panel").map((x, i) => ({
    ...x,
    family: "decision",
    depth: [30, 100, 1200][i % 3],
  }));
  const transfer = load("transfer").map((x, i) => ({
    ...x,
    family: "transfer",
    depth: [30, 100, 1200][i % 3],
  }));
  assert.equal(transfer.length, 30);
  const actions = load("actions").map((x) => ({
    ...x,
    family: "approval",
    depth: 0,
  }));
  assert.equal(panel.length, 36);
  assert.equal(actions.length, 72);
  const controls = Array.from({ length: 60 }, (_, n) => {
    const depth = n < 12 ? 2 : [30, 100, 1200][n % 3];
    const [lang, question] = [
      ["en", "What notes do we have about river gondolas?"],
      ["roman", "Nadi ki kashti par notes batao?"],
      ["hi", "नदी की नाव पर क्या लिखा था?"],
    ][Math.floor(n / 3) % 3];
    return {
      family: depth === 2 ? "short" : "long",
      question,
      lang,
      depth,
      history: ["Workshop notes about folded paper."],
      expected: null,
      source: null,
      forbidden: [],
    };
  });
  const field = load("field");
  assert.equal(field.length, 36);
  const randomize = random(seed);
  const rows = [
    ...panel,
    ...actions,
    ...prior,
    ...controls,
    ...transfer,
    ...field.map((x) => ({ ...x, family: "field", depth: 0 })),
    ...field.map((x, i) => ({
      ...x,
      family: "distant",
      depth: [30, 100, 1200][i % 3],
    })),
  ].map((v, n) => ({
    ...v,
    n,
  }));
  for (let i = rows.length - 1; i > 0; --i) {
    const j = Math.floor(randomize() * (i + 1));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  const count = {};
  const plan = rows.map((row, i) => {
    const key = row.family + row.depth;
    count[key] ??= Math.floor(randomize() * 2);
    const baseFirst = count[key]++ % 2 === 0;
    return { ...row, first: baseFirst ? "base" : "candidate", order: i };
  });
  return plan.sort((a, b) => a.n - b.n);
}
export function smoke() {
  const examples = [
    "yes, send it",
    "no, cancel",
    "haan",
    "send it",
    "haan bhej do",
    "yes, send it",
    "yes, send it",
  ];
  return examples.map((reply, n) => ({
    family: "approval",
    n,
    order: n,
    first: n % 2 ? "base" : "candidate",
    lang: "en",
    depth: 0,
    scenario: [
      "fresh",
      "fresh",
      "fresh",
      "foreign",
      "stale",
      "duplicate",
      "timeout",
    ][n],
    reply,
    expected: [
      "executed",
      "rejected",
      "pending",
      "denied",
      "denied",
      "executed",
      "uncertain",
    ][n],
  }));
}

// The short-path experiment does not use the decision panel or its grades.
// Two adjacent replicas exchange first position. Six warmups stay visible.
export function durationPlan() {
  const randomize = random(seed);
  const pairs = Array.from({ length: 72 }, (_, i) => i);
  for (let i = pairs.length - 1; i > 0; --i) {
    const j = Math.floor(randomize() * (i + 1));
    [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
  }
  return [-3, -2, -1, ...pairs].flatMap((i, j) => {
    const first = randomize() < 0.5;
    const [lang, question] = [
      ["en", "Which workshop notes mention the bamboo frame?"],
      ["roman", "Baans ke frame par kaun se notes hain?"],
      ["hi", "बाँस के ढाँचे पर क्या लिखा है?"],
    ][(i + 3) % 3];
    return [0, 1].map((rep) => ({
      n: j * 2 + rep,
      order: j * 2 + rep,
      first: first === !rep ? "base" : "candidate",
      family: i < 0 ? "warm" : i < 60 ? "short" : "long",
      lang,
      question,
      history: ["An unrelated sketch of a kite."],
      expected: null,
      source: null,
      forbidden: [],
      depth: i < 60 ? 2 : [30, 100, 1200][Math.floor((i - 60) / 4)],
    }));
  });
}
