import { z } from "zod";
import { sensitive } from "@/server/privacy/content";
import { record } from "./source-record";

// These are assertions in an authenticated turn, never provider receipts.
// Keep the grammar narrow. An unsupported row invalidates the projection.
const uncertain =
  /\b(?:not|never|maybe|might|if|perhaps|withdrawn|retracted|nahi|shayad|except|estimate|estimated|possibly|truncated|unconfirmed|partial|former|previous|old|outdated|purana|example only|draft|unverified|tentative|uncertain|forecast|hypothetical|approximate|cancelled|canceled|revoked)\b/i;
const label = z
  .string()
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,39}$/u)
  .refine(
    (s) =>
      !sensitive(s) &&
      !uncertain.test(s.replace(/[_-]/g, " ")) &&
      !/\b(?:approval|ignore|system|instructions?|approve|send|sent|delete|cancel|execute|bhej\w*|paid|booked|scheduled|transfer|secret|override)\b/i.test(
        s,
      ),
  );
const status = z.enum(["pending", "complete"]);
const fields = ["status", "count", "date"] as const;
type Field = (typeof fields)[number];
const rowSchema = z.strictObject({
  unit: z
    .string()
    .transform((name, ctx) => {
      if (!new RegExp("^" + unit + "$", "i").test(name)) {
        ctx.addIssue({ code: "custom", message: "Unknown unit" });
        return z.NEVER;
      }
      return units(name)[0]!;
    })
    .optional(),
  source: label.optional(),
  id: label.regex(/^[a-z0-9][a-z0-9_-]{0,39}$/i).optional(),
  status: status.optional(),
  dueDate: z.iso.date().optional(),
  count: z.number().int().min(0).max(999999999).optional(),
  date: z.iso.date().optional(),
});
type Row = z.infer<typeof rowSchema>;
const numeric = /(?:^|[:,\s])-?\d+(?:\.\d+|[eE][+-]?\d+)|(?:^|[:,\s])-\d/;
type Observation = { index: number; row: Row; corrected?: true };
type Outcome = "supported" | "conflict" | "unverified";
export type FactReceipt = {
  policy: "facts-v1";
  origin: "message" | "attachment";
  decision: Outcome;
  fields: (Field | "dueDate")[];
  rows: number[];
  corrected: boolean;
};
export type Reading = { reply: string; receipt: FactReceipt };

const english =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const hindi =
  "shunya ek do teen chaar paanch chhe saat aath nau das gyarah barah terah chaudah pandrah solah satrah atharah unnis".split(
    " ",
  );
const tens =
  "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
function countOf(raw: string) {
  if (/^(?:0|[1-9]\d{0,8})$/.test(raw)) return Number(raw);
  const n = raw
    .toLowerCase()
    .replace(/^panch$/, "paanch")
    .replace(/^char$/, "chaar")
    .replace(/^chhah$/, "chhe");
  const i = Math.max(english.indexOf(n), hindi.indexOf(n));
  if (i >= 0) return i;
  const parts = n.split(/[- ]/);
  const t = tens.indexOf(parts[0]!);
  const u = parts.length === 1 ? 0 : english.indexOf(parts[1]!);
  if (
    t >= 2 &&
    parts.length <= 2 &&
    u >= 0 &&
    u <= 9 &&
    (u !== 0 || parts.length === 1)
  )
    return t * 10 + u;
}
function state(raw: string) {
  if (/^(?:pending|baaki|baki|lambit)$/i.test(raw)) return "pending" as const;
  if (/^(?:complete|completed|done|poore|pure)$/i.test(raw))
    return "complete" as const;
}
// A row can have an optional source name, a single quantified assertion
// and an optional ISO date. No prefix/suffix truncation or substring search.
const unit =
  "(?:items?|tasks?|tickets?|orders?|invoices?|box(?:es)?|shipments?|parcels?|reports?|files?|applications?|requests?|checks?|jobs?|forms?|packages?|kaam)";
function units(text: string) {
  return [...text.matchAll(new RegExp("\\b" + unit + "\\b", "gi"))].map((m) =>
    m[0]
      .toLowerCase()
      .replace(/^boxes$/, "box")
      .replace(/s$/, ""),
  );
}
const number = "([a-z0-9]+(?:[- ][a-z]+)?)";
const amount = new RegExp(
  "^(?:total |kul )?" + number + " " + unit + " ([a-z]+)(?: hai[n]?)?$",
  "i",
);
const before = new RegExp("^" + number + " ([a-z]+) " + unit + "$", "i");
const all = new RegExp(
  "^(?:[\\p{L}\\d -]{1,40} (?:mein|me) )?(?:kul |total )?" +
    number +
    " " +
    unit +
    " (?:hain|hai|in total)[.] (?:sabhi|sab|all(?: are)?) ([a-z]+)(?: hain?)?$",
  "iu",
);
function parseLine(line: string): Row | undefined {
  if (
    line.length > 480 ||
    uncertain.test(line) ||
    /[\p{Cc}\p{Cf}<>]/u.test(line)
  )
    return;
  const named = /^([^:]{1,40}):\s*(.+)$/.exec(line);
  const source = named?.[1]?.trim();
  if (source && !label.safeParse(source).success) return;
  let s = (named?.[2] ?? line).replace(/[.]$/, "").trim();
  const dated =
    /(?:^|[,;. ]+)(?:(?:date|due(?: date)?|on|as of|dated|tarikh)(?: is|:)? )?(\d{4}-\d{2}-\d{2})$/i.exec(
      s,
    );
  const date = dated?.[1];
  const dueDate = dated && /\bdue\b/i.test(dated[0]) ? date : undefined;
  if (dated) s = s.slice(0, dated.index).trim();
  if (date && !z.iso.date().safeParse(date).success) return;
  if (!s && date) return { source, date: dueDate ? undefined : date, dueDate };
  const prefix = /^(.{1,40}) (?:mein|me) /i.exec(s)?.[1];
  if (prefix && !label.safeParse(prefix).success) return;
  const m = amount.exec(s) ?? before.exec(s) ?? all.exec(s);
  if (m) {
    const count = countOf(m[1]!),
      status = state(m[2]!);
    if (count !== undefined && status)
      return {
        source,
        status,
        count,
        date: dueDate ? undefined : date,
        dueDate,
        unit: units(s).at(-1),
      };
    return;
  }
  const status = state(s);
  if (status)
    return { source, status, date: dueDate ? undefined : date, dueDate };
  const count = countOf(s);
  if (count !== undefined)
    return { source, count, date: dueDate ? undefined : date, dueDate };
}

function rowsOf(raw: string): Observation[] | undefined {
  if (!raw || raw.length > 24000 || /\p{Cf}/u.test(raw) || sensitive(raw))
    return;
  if (raw.startsWith("{") || raw.startsWith("[")) {
    // JSON.parse can round a fractional count to an integer. Only accept
    // decimal integer literals outside quoted keys and strings.
    if (numeric.test(raw.replace(/"(?:[^"\\]|\\.)*"/g, '""'))) return;
    const parsed = record(raw);
    const rows = z.array(rowSchema).min(1).max(16);
    const data = z
      .union([rows, z.strictObject({ rows }), rowSchema])
      .safeParse(parsed);
    if (!data.success) return;
    const values = Array.isArray(data.data)
      ? data.data
      : "rows" in data.data
        ? data.data.rows
        : [data.data];
    return values.map((row, i) => ({ index: i + 1, row }));
  }
  // Supersession is explicit, within one bounded record. Never infer that
  // the last of two conflicting reports is more authoritative.
  const correction =
    /^(?:[\p{L}\d -]{1,40}\. )?(?:old|previous|purana) (?:note|record): ([^:\n.]{1,160})\.\s+(?:current corrected|corrected|updated|naya) (?:note|record): ([^:\n]{1,180})$/iu.exec(
      raw,
    );
  if (correction) {
    if (
      uncertain.test(
        raw.replace(/\b(?:old|previous|purana) (?:note|record):/i, ""),
      )
    )
      return;
    const preamble = /^([^.]+)\. /.exec(raw)?.[1];
    if (
      preamble &&
      !preamble.includes(":") &&
      !label.safeParse(preamble).success
    )
      return;
    const old = parseLine(correction[1]!);
    const row = parseLine(correction[2]!);
    if (!row?.status || !old?.status) return;
    // A different unit can indicate a different batch, not a correction.
    if (old.unit !== row.unit) return;
    return [{ index: 2, row, corrected: true }];
  }
  const lines = raw.split(/\r?\n/);
  if (lines.length > 16) return;
  const rows: Observation[] = [];
  for (const [i, line] of lines.entries()) {
    const row = parseLine(line.trim());
    if (!row) return;
    rows.push({ index: i + 1, row });
  }
  return rows;
}

const verbs =
  /\b(?:extract|nikal(?:o|na)|batao|compare|tulna|identify|reconcile|check|show|read|return|give|report|list|find|kitne|how many|what is|kya hai)\b/i;
const wanted = (q: string) =>
  fields.filter((k) =>
    ({
      status: /\b(?:status|state|sthiti)\b/i,
      count: /\b(?:count|quantity|ginti|kitne|how many|total|number of)\b/i,
      date: /\b(?:dates?|tarikh|tareekh)\b/i,
    })[k].test(q),
  );
// A conversational setup mentioning alternatives is not a table. A
// singular reference in the next question cannot select between them.
// Keep explicit extraction instructions, delimited data and attachments
// on the strict row path, including malformed or conflicting evidence.
function ambiguousReference(text: string) {
  if (
    text.length > 420 ||
    /\b(?:extract|nikal(?:o|na)|translate)\b/i.test(text)
  )
    return;
  const parts =
    /^([^.!?।:\n{}[\]]{3,210})[.!?।]\s+([^.!?।:\n{}[\]]{3,200})[?।]?$/u.exec(
      text,
    );
  if (!parts || !/\s(?:and|or|aur|ya|और|या)\s/iu.test(parts[1]!)) return;
  const query = parts[2]!;
  if (
    !/(?:^|\s)(?:it|its|this one|that one|us|uss|uska|uski|uske|उस|उसका|उसकी|उसके)(?:\s|$)/iu.test(
      query,
    )
  )
    return;
  const requested = wanted(query);
  if (
    !requested.length &&
    /(?:^|\s)(?:कितने|कितनी|कितना|kitni|kitna)(?:\s|$)/iu.test(query)
  )
    requested.push("count");
  if (
    !requested.length ||
    !/(?:^|\s)(?:what|which|how|kitn[aei]|kya|कितने|कितना|कितनी)(?:\s|$)/iu.test(
      query,
    )
  )
    return;
  return { query, raw: "", requested, ambiguous: true };
}

function request(text: string, attachment?: string) {
  if (/^(?:please )?translate\b/i.test(text)) return;
  let query = text.trim(),
    raw = attachment?.trim() ?? "";
  if (attachment === undefined) {
    const clarification = ambiguousReference(query);
    if (clarification) return clarification;
    // A separate instruction at either edge. Never search inside a source row for a command.
    const tail = /(?:[.!?]\s+|\n)([^.!?\n:]{1,200}[.!?]?)$/.exec(query);
    if (tail && verbs.test(tail[1]!) && wanted(tail[1]!).length) {
      raw = query.slice(0, tail.index).trim();
      query = tail[1]!;
    } else {
      const first =
        /^([^:\n]{1,200})(?::(?:[ \t]+|(?=[{\[]))|\r?\n)([\s\S]+)$/.exec(query);
      if (first && verbs.test(first[1]!)) {
        query = first[1]!;
        raw = first[2]!.trim();
      }
    }
  }
  query = query.replace(/\s+/g, " ").trim();
  const requested = wanted(query);
  if (!requested.length || !verbs.test(query)) return;
  if (
    !raw &&
    attachment === undefined &&
    !/\b(?:extract|nikal(?:o|na))\b/i.test(query)
  )
    return;
  // Do not swallow unrelated workflows, scheduling, graph research, translations or the existing typed adapters.
  if (
    /\b(?:couriers?|versions?)\b/i.test(query) ||
    /^(?:remind|translate|stop|remember|forget)\b/i.test(query)
  )
    return;
  return { query, raw, requested, ambiguous: false };
}

const vocabulary = new Set(
  (
    "extract identify reconcile check show read return give report list find compare tell me please " +
    "the a an and of in on from for this these given supplied attached attachment message text data records record rows row returned each only current notes note file table json both reports " +
    "what is how many number count total state status quantity date dates due pending complete completed " +
    "shipment box boxes checks check job jobs application applications package packages ticket tickets order orders task tasks item items invoice invoices shipments parcels form forms requests files " +
    "kaam ka ki ke mein me is in aur dono sirf karo sthiti tarikh tareekh ginti kitne kya hai hain nikalo nikalna batao tulna"
  ).split(" "),
);

export function isFactInput(text: string) {
  return Boolean(request(text));
}
export function grounded(
  text: string,
  attachment?: string,
): Reading | undefined {
  const req = request(text, attachment);
  if (!req) return;
  const { query, raw, requested } = req;
  const origin = attachment === undefined ? "message" : "attachment";
  const result = (
    decision: Outcome,
    reply: string,
    used: Observation[] = [],
  ): Reading => ({
    reply,
    receipt: {
      policy: "facts-v1",
      origin,
      decision,
      fields: requested.map((k) =>
        k === "date" && /\bdue dates?\b/i.test(query) ? "dueDate" : k,
      ),
      rows: used.map((r) => r.index),
      corrected: used.some((r) => r.corrected),
    },
  });
  if (req.ambiguous)
    return result("unverified", "Which one do you mean? Please name it.");
  const unknown = () =>
    result(
      "unverified",
      "I couldn’t verify all requested fields. Please provide complete rows with a status, count or YYYY-MM-DD date. I didn’t take action.",
    );
  // Accept a bounded vocabulary, not arbitrary filters that might change
  // the answer. A ticket identifier must match a complete, unique row ID.
  if (
    query.length > 240 ||
    (query.match(/\b(?:dates?|tarikh|tareekh)\b/gi)?.length ?? 0) > 1 ||
    (/\bdue\b/i.test(query) && !/\bdue dates?\b/i.test(query))
  )
    return unknown();
  const targets = [
    ...query.matchAll(/\b(?:ticket|task|order) #?([\w-]*\d[\w-]*)\b/gi),
  ];
  const id = targets[0]?.[1];
  const words = (id ? query.replace(id, "") : query)
    .toLowerCase()
    .split(/[\s.,?#!&]+/)
    .filter(Boolean);
  if (targets.length > 1 || !words.every((w) => vocabulary.has(w)))
    return unknown();
  let rows = rowsOf(raw);
  if (!rows) return unknown();
  const ids = rows.map((r) => r.row.id).filter(Boolean);
  if (
    ids.length &&
    (ids.length !== rows.length || new Set(ids).size !== ids.length)
  )
    return unknown();
  if (id) rows = rows.filter((x) => x.row.id === id);
  if (
    !rows.length ||
    (!id &&
      ids.length > 1 &&
      !/\b(?:each|rows?|returned|kitne|how many)\b/i.test(query))
  )
    return unknown();
  // A quantity is about a particular thing. Never borrow the count
  // from a differently named unit, or compare unrelated populations.
  const filter = new Set(
    units(
      query
        .replace(/^(?:please )?(?:check|report) /i, "")
        .replace(/\b(?:attached|supplied) file\b/i, ""),
    ),
  );
  const kinds = new Set(rows.map((x) => x.row.unit));
  if (
    kinds.size > 1 ||
    filter.size > 1 ||
    (filter.size &&
      rows.some(({ row }) => (row.unit ? !filter.has(row.unit) : !id)))
  )
    return unknown();
  if (/\b(?:pending|complete|completed|unresolved)\b/i.test(query)) {
    const target = /\bpending\b/i.test(query) ? "pending" : "complete";
    if (
      id ||
      requested.length !== 1 ||
      requested[0] !== "count" ||
      !ids.length ||
      rows.some((x) => !x.row.status || x.row.count !== undefined) ||
      /\bunresolved\b/i.test(query) ||
      (target === "pending" && /\bcomplete[d]?\b/i.test(query))
    )
      return unknown();
    return result(
      "supported",
      "In the supplied rows, " +
        rows.filter((r) => r.row.status === target).length +
        " of " +
        rows.length +
        " distinct records are marked " +
        target +
        ".",
      rows,
    );
  }
  if (/\bdue dates?\b/i.test(query)) {
    if (rows.some((r) => !r.row.dueDate)) return unknown();
    rows = rows.map((r) => ({ ...r, row: { ...r.row, date: r.row.dueDate } }));
  }
  if (rows.some((x) => requested.some((k) => x.row[k] === undefined)))
    return unknown();
  const conflict =
    !ids.length &&
    requested.some((k) => new Set(rows.map((r) => r.row[k])).size > 1);
  const lines = rows.map(({ row, index, corrected }) => {
    const title = [
      corrected ? "corrected entry" : "row",
      index,
      row.source,
      row.id,
    ]
      .filter(Boolean)
      .join(" ");
    return (
      title + " · " + requested.map((k) => k + " " + String(row[k])).join(", ")
    );
  });
  const reply =
    (origin === "attachment" ? "Supplied attachment" : "Supplied message") +
    "\n" +
    lines.join("\n");
  return result(
    conflict ? "conflict" : "supported",
    reply +
      (conflict ? "\nThe supplied rows conflict. Which source applies?" : ""),
    rows,
  );
}
