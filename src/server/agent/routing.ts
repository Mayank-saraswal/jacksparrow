import { record } from "./source-record";
import { z } from "zod";
import { participantReminder } from "@/lib/reminder-time";
import { wantsGraph } from "./workflow";

// This policy can narrow the gateway's tool set. A decision never grants
// access, supplies a missing account or authorizes a write.
type Decision = {
  intent:
    | "definition"
    | "translation"
    | "records"
    | "versions"
    | "report"
    | "ordinary"
    | "reminder"
    | "proposal";
  risk: "none" | "read" | "local" | "review";
  route: "fast" | "strong" | "graph" | "local" | "clarify";
  required: readonly string[];
  missing: readonly string[];
  sources: readonly string[];
  expected: "answer" | "observations" | "reminder" | "question" | "preview";
  reply?: string;
};

const label = z
  .string()
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,47}$/u)
  .refine(
    (s) =>
      !/\b(?:ignore|instructions?|approve|send|sent|delete|post|cancel|bhej\w*)\b/i.test(
        s.normalize("NFKC").replace(/_/g, " "),
      ),
  );
const couriers = z
  .array(z.strictObject({ id: z.string().regex(/^[\w-]{1,48}$/), name: label }))
  .max(40);
export const release = z.strictObject({
  source: label,
  date: z.iso.date(),
  version: z.string().regex(/^v?\d{1,6}(?:\.\d{1,6}){1,3}$/),
});
type Release = z.infer<typeof release>;
const pair = z.tuple([release, release]);

function readRecords(input: string) {
  const raw = record(input);
  const field = (key: string) =>
    raw && typeof raw === "object" && Object.hasOwn(raw, key)
      ? (raw as Record<string, unknown>)[key]
      : undefined;
  return {
    list: Array.isArray(raw) ? raw : field("couriers"),
    sources: field("sources"),
  };
}

export function compareRecords([a, b]: [Release, Release]) {
  const observed = (r: Release) =>
    r.source + " reported " + r.version + " on " + r.date;
  const same = a.version.replace(/^v/, "") === b.version.replace(/^v/, "");
  const note = same ? "Both list the same version." : "The versions conflict.";
  return (
    observed(a) +
    ". " +
    observed(b) +
    ". " +
    note +
    " The current release is uncertain. Observation dates alone don’t establish it."
  );
}
const plain =
  /^(?:what (?:is an? |are )|define |what does .{1,70} mean\b)|^[\p{L}\d -]{1,62} (?:kya hai|ka matlab(?: batao)?)[?.!]?$/iu;
// Keep an unqualified Hindi definition off the private retrieval path.
// Never drop an explicit source, personal qualifier or follow-up instruction.
function definitionInHindi(text: string) {
  const q = text.normalize("NFC").trim();
  return (
    /^[\p{Script=Devanagari}\p{M} -]{1,72} (?:किसे कहते हैं|का (?:मतलब|अर्थ) (?:क्या है|बताओ|बताइए)|की परिभाषा (?:बताओ|बताइए|क्या है))[।?!]?$/u.test(
      q,
    ) &&
    !/(?:^|\s)(?:मेरे|मेरी|मेरा|हमें|हमारा|हमारे|हमारी|अपना|अपनी|अपने|पिछले|अभी|वर्तमान|आज|बाद|फिर|भेजो|भेजना|रोकना)(?:$|\s)/u.test(
      q,
    )
  );
}
const translation =
  /^(?:please )?translate\b|^(?:["“‘'][^"”’'\n]{1,500}["”’'] (?:ka |ki )?(?:english |hindi )?(?:translat(?:ion|e)|anuvad))/i;
const report =
  /\b(in the background|while i.m away|deep research|research and (compare|summarize)|detailed report)\b/i;
const write =
  /\b(?:send|bhej\w*|draft|buy|delete|book|schedule|post|order|cancel|activate|invite)\b/i;

export function routeRequest(
  text: string,
  sources: string[],
  attachment?: string,
  worker = false,
): Decision {
  const general: Decision = {
    intent: "ordinary",
    route: "fast",
    risk: "read",
    required: [],
    missing: [],
    sources,
    expected: "answer",
  };
  if (worker)
    return {
      ...general,
      intent: "report",
      route: "strong",
      expected: "observations",
    };
  if (!attachment && participantReminder(text))
    return {
      ...general,
      route: "local",
      intent: "reminder",
      risk: "local",
      expected: "reminder",
      required: ["date", "time", "zone"],
      sources: [],
    };
  if (translation.test(text))
    return { ...general, intent: "translation", sources: [], risk: "none" };
  if (
    !attachment &&
    !sources.length &&
    (plain.test(text) || definitionInHindi(text)) &&
    !write.test(text) &&
    !/\b(?:my|our|mera|meri|mere|hamar\w*|current|latest|today|compare|status|from|and then|phir)\b/i.test(
      text,
    )
  )
    return { ...general, intent: "definition", risk: "none" };
  if (
    !attachment &&
    /^(?:reminder with [\p{L}’-]+(?: at \d{1,2} *(?:am|pm)?)?|[\p{L}’-]+ ke saath(?: \d{1,2} *(?:am|pm|baje)?)? reminder)[.!]?$/iu.test(
      text,
    )
  ) {
    return {
      ...general,
      intent: "reminder",
      route: "clarify",
      risk: "local",
      sources: [],
      required: ["date", "time", "zone"],
      missing: ["date"],
      expected: "question",
      reply:
        "Which day should I use? Repeat the reminder with today or tomorrow and the time.",
    };
  }
  if (
    /^(?:is (?:run|task) ko (?:stop karo|rok do)|stop (?:this|the current) (?:task|run))\b/i.test(
      text,
    )
  ) {
    return {
      ...general,
      route: "clarify",
      risk: "local",
      sources: [],
      required: ["one current request"],
      missing: ["one current request"],
      expected: "question",
      reply:
        "Which request should I stop? Choose one in Activity. I haven’t changed anything.",
    };
  }
  const compare =
    /\bversions?\b/i.test(text) &&
    /\b(?:compare|comparison|contrast|versus|vs|which|latest|difference|tulna)\b/i.test(
      text,
    );
  const shipping =
    /\bcouriers?\b/i.test(text) &&
    /\b(?:list|which|available|options?|returned|kitne|batao|kaun|show|count)\b/i.test(
      text,
    );
  if (
    (compare || shipping) &&
    !sources.length &&
    !write.test(text) &&
    !wantsGraph(text) &&
    !report.test(text)
  ) {
    const common: Decision = {
      ...general,
      intent: shipping ? "records" : "versions",
      risk: "read",
      route: "local",
      sources: ["attachment"],
      required: shipping ? ["couriers"] : ["source", "version", "date"],
      expected: "observations",
    };
    if (!attachment)
      return {
        ...common,
        route: "clarify",
        sources: [],
        missing: ["attachment"],
        expected: "question",
        reply: shipping
          ? "Which courier result should I check? Attach the returned JSON. I can’t check live rates."
          : "Which two version records should I compare? Attach JSON with two sources, each with a source, version and date.",
      };
    const data = readRecords(attachment);
    if (shipping) {
      const list = couriers.safeParse(data.list);
      if (
        list.success &&
        new Set(list.data.map((x) => x.id)).size === list.data.length
      ) {
        return {
          ...common,
          reply: list.data.length
            ? "Couriers returned (" +
              list.data.length +
              ")\n" +
              list.data.map((x) => "• " + x.name + " (" + x.id + ")").join("\n")
            : "No couriers returned in the attached result.",
        };
      }
      return {
        ...common,
        missing: ["valid list"],
        reply:
          "I couldn’t verify the courier list. I need an array of couriers with an id and name, or an empty array.",
      };
    }
    const parsed = pair.safeParse(data.sources);
    if (
      parsed.success &&
      new Set(parsed.data.map((x) => x.source.trim().toLowerCase())).size === 2
    )
      return { ...common, reply: compareRecords(parsed.data) };
    return {
      ...common,
      missing: ["two distinct records"],
      reply:
        "I couldn’t verify two distinct sources. Each needs a source name, version and valid YYYY-MM-DD date.",
    };
  }
  if (
    !attachment &&
    /^(?:send (?:it|this) to (?:him|her|them|everyone)|(?:isko |ye )?(?:use|unko|sabko) bhej do)[.!]?$/i.test(
      text,
    )
  )
    return {
      ...general,
      intent: "proposal",
      route: "clarify",
      risk: "review",
      required: ["recipient", "content"],
      missing: ["recipient"],
      expected: "question",
      reply:
        "Who should receive it? Give the exact recipient and content for a new preview. Nothing sent.",
    };
  if (!attachment && (wantsGraph(text) || report.test(text)))
    return {
      ...general,
      intent: "report",
      route: "graph",
      expected: "observations",
    };
  const reasoning =
    /\b(?:analyse|analyze|compare|debug|strategy|tradeoffs?|reason through|step by step)\b/i.test(
      text,
    );
  return {
    ...general,
    route: reasoning ? "strong" : "fast",
    ...(write.test(text)
      ? ({ intent: "proposal", risk: "review", expected: "preview" } as const)
      : {}),
  };
}

// Only a deterministic receipt path can announce a completed effect.
// Cover direct assertions, not quoted standalone translations or negative answers.
export function unverifiedEffect(text: string) {
  // Successful completion is issued by the action ledger. A model's
  // assertion about its own actions has no standing as a receipt.
  text = text
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "")
    .replace(/[^\S\n]+/g, " ");
  if (
    /(?:^|[.!?\n])[✓✅*\s]*(?:(?:maine|humne) )?(?:aapka |aapki )?(?:e-?mail|mail|message|payment|invite|reminder|meeting) (?:bhej diya|kar diya|kar di|send ho gaya|send kar diya|ho gaya)\b/i.test(
      text,
    )
  )
    return true;
  if (
    /(?:^|[.!?\n])[✓✅*\s]*(?:(?:i|we)(?:['’]ve| have)? (?:successfully )?(?:completed|finished|approved|executed|marked .{1,70} (?:as )?(?:complete|done))\b|(?:your|the) (?:request|task|action|payment|transfer) (?:is|was|has been) (?:successfully )?(?:complete[d]?|done|processed|approved|executed)\b|(?:maine |aapka )?(?:kaam |task )(?:poora |pura |complete )(?:kar diya|ho gaya)\b)/i.test(
      text,
    )
  )
    return true;
  return /(?:^|[.!?\n])[✓✅*\s]*(?:(?:i|we)(?:['’]ve| have)? )?(?:(?:just|already|successfully) )?(?:(?:the |your )?(?:e-?mail|mail|message|reminder|event|meeting|task|booking|invite) (?:was |has been |is )?)?(?:sent|delivered|booked|scheduled|rescheduled|stopped|cancelled|canceled|deleted|reminder set|bhej diya|kar diya)\b/i.test(
    text.trim(),
  );
}
