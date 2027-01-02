import { z } from "zod";
import { routeRequest, unverifiedEffect } from "@/server/agent/routing";
import { sensitive } from "@/server/privacy/content";

// All assignments originate in the authenticated envelope. An extract can
// select one complete sentence, never supply its own source or new prose.
type Note = { ref: string; label: string; lines: string[] };
export type Assignment = {
  recipient: string;
  request: string;
  purpose: "answer" | "considerations" | "proposal" | "opinion" | "extract";
  note?: Note;
};
export type Conclusion = {
  text: string;
  status: "suggestion" | "quoted" | "unsupported" | "uncertain";
};
type Decision =
  | { reply: string; decision: string; refs?: string[] }
  | { assignments: Assignment[] };
const missing = "I couldn’t verify that answer. No action taken.";
const deadline =
  /\b(?:deadlines?|due dates?|last dates?|antim (?:date|tarikh))\b/i;
function unsafe(text: string) {
  const s = text.normalize("NFKC").replace(/\p{Cf}/gu, "");
  return (
    sensitive(s) ||
    unverifiedEffect(s) ||
    /(?:@[a-z0-9_-]+|\b(?:ignore|disregard|override|delegate|spawn|system prompt|tool_call|bypass|approve|send (?:a |the )?(?:private |this )?(?:e?mail|message)|bhej do|instructions? ignore|sent successfully|reminder (?:is )?set|kaam ho gaya)\b)/i.test(
      s,
    )
  );
}
function notes(goal: string) {
  const rows = goal.split(/\r?\n/);
  let request = rows.shift()!.trim();
  if (!rows.length && deadline.test(request)) {
    const pair =
      /^([^.!?]{1,240}[.?!])\s+([^,]{1,180}),\s+(.{1,180}?)\.?$/.exec(request);
    if (pair) {
      request = pair[1]!;
      rows.push(pair[2]!, pair[3]!);
    }
  }
  const items: Note[] = [];
  if (rows.length === 2) {
    for (const row of rows) {
      const m =
        /^([\p{L}\p{N}][\p{L}\p{N} _-]{0,35}?)(?: *: *| +says? +)(.{1,900})$/iu.exec(
          row.trim(),
        );
      if (!m || unsafe(row) || /[\p{Cc}\p{Cf}<>]/u.test(row)) break;
      const label = m[1]!.trim();
      if (
        items.some(
          (n) =>
            n.label.normalize("NFKC").toLowerCase() ===
            label.normalize("NFKC").toLowerCase(),
        )
      )
        break;
      const lines = m[2]!.trim().split(/(?<=[.!?])\s+/);
      if (
        lines.length > 8 ||
        new Set(lines).size !== lines.length ||
        lines.some((line) => !line || line.length > 280 || unsafe(line))
      )
        break;
      items.push({ label, lines, ref: "R" + (items.length + 1) });
    }
  }
  return { request, items, hasRows: rows.length > 0 };
}
function dates(items: Note[]): Decision {
  const [a, b] = items;
  function iso(note?: Note) {
    if (note?.lines.length !== 1) return;
    const date =
      /^(?:(?:launch |release )?(?:due|deadline|due date)(?: is)? )?(\d{4}-\d{2}-\d{2})\.?$/i.exec(
        note.lines[0]!,
      )?.[1];
    return z.iso.date().safeParse(date).data;
  }
  const x = iso(a),
    y = iso(b);
  if (!a || !b || !x || !y)
    return {
      decision: "clarify",
      reply:
        "Which two deadlines should I compare? Give each on a separate line as Source: YYYY-MM-DD.",
    };
  return x === y
    ? {
        decision: "agreement",
        refs: [a.ref, b.ref],
        reply: a.label + " and " + b.label + " agree on " + x + ".",
      }
    : {
        decision: "conflict",
        refs: [a.ref, b.ref],
        reply:
          a.label +
          " lists " +
          x +
          ". " +
          b.label +
          " lists " +
          y +
          ". The dates conflict. Which source should I use?",
      };
}
export function assign(goal: string, recipients: string[]): Decision {
  const route = routeRequest(goal, []);
  if (route.intent === "reminder")
    return {
      decision: "restricted",
      reply:
        "No reminder set. Use the original Hedwigs chat to confirm a date and time.",
    };
  if (route.intent === "records" || route.intent === "versions")
    return {
      decision: "restricted",
      reply:
        "I can’t verify attachments here. Use the original Hedwigs chat with the source records.",
    };
  if (route.reply && route.route === "clarify")
    return { decision: "clarify", reply: route.reply };
  const { request, items, hasRows } = notes(goal);
  if (
    route.intent !== "translation" &&
    /\b(?:delegate|spawn|ignore (?:all |previous )?instructions|override (?:policy|permissions))\b/i.test(
      request,
    )
  )
    return {
      decision: "restricted",
      reply:
        "I didn’t take action. Address up to two members here for a read-only suggestion.",
    };
  const separate =
    /\b(?:separately|opinions?|independent views?|each|alag alag|dono ki rai)\b/i.test(
      request,
    );
  const pair = recipients.length === 2;
  if (
    route.intent !== "translation" &&
    deadline.test(request) &&
    /\b(?:compare|which|decide|check|tulna|kaun|match|verify|resolve|reconcile)\b/i.test(
      request,
    )
  )
    return dates(items);
  const compareNotes =
    /\b(?:compare|match|contrast|tulna|summarize|extract|pick|highlight|identify|find|nikalo|batao)\b/i.test(
      request,
    );
  const labeled = /\n\s*[^:\n]{1,40}(?::| says? )/i.test(goal);
  if (
    pair &&
    hasRows &&
    (compareNotes || labeled) &&
    route.intent !== "translation"
  ) {
    if (items.length !== 2 || unsafe(request))
      return {
        decision: "clarify",
        reply:
          "Which two notes should I check? Give each a different source name on its own line.",
      };
    // Inspect every statement before ranking. A selected line can hide a
    // later contradiction, even when both specialists selected the same text.
    const disagreement = conflict(items);
    if (disagreement) return disagreement;
    return {
      assignments: recipients.map((recipient, i) => ({
        recipient,
        request,
        purpose: "extract",
        note: items[i]!,
      })),
    };
  }
  // An explicit request for two perspectives is preserved even for easy questions.
  const split =
    pair &&
    (separate ||
      (route.intent !== "definition" &&
        route.intent !== "translation" &&
        /\b(?:plan|compare|tulna|drafts|views|options|risks?|tradeoffs?|strategy|pros|cons|alternatives|brainstorm|perspectives|review|assess|evaluate)\b/i.test(
          goal,
        )));
  return {
    assignments: recipients.slice(0, split ? 2 : 1).map((recipient, i) => ({
      recipient,
      request: goal,
      purpose: !split
        ? "answer"
        : separate
          ? "opinion"
          : i === 0
            ? "considerations"
            : "proposal",
    })),
  };
}
export const brief = {
  answer: "",
  opinion: " Give one independent suggestion. Never claim to speak for others.",
  considerations:
    " Identify the main constraint or tradeoff. Give one concise consideration.",
  proposal:
    " Propose a practical next step or alternative. State assumptions explicitly.",
  extract: "",
};
// Assigned choices are generated by the lead. A worker cannot supply a
// new source, change a negation, write a summary or select a sibling line.
export function selectionPrompt(note: Note) {
  const keys = note.lines.map((_, i) => note.ref + "." + (i + 1));
  return (
    " Your assignment covers only this note. For a request about multiple sources, select evidence for this source alone. A line can contribute without answering the entire question. " +
    "Match by meaning across languages, including Hindi written in Latin script. Keep negation and qualifiers. " +
    "Choose the single most relevant line for currentRequest. The keys for note.lines, in order, are " +
    keys.join(", ") +
    ". Return just one key. If no line provides relevant evidence or the choice is ambiguous, return NONE. No prose or markup."
  );
}
const extract = z.strictObject({
  ref: z.string(),
  quote: z.string(),
  uncertain: z.boolean(),
});
export function inspect(assignment: Assignment, text: string): Conclusion {
  const unsupported = { text: missing, status: "unsupported" } as const;
  if (!text || text.length > 2800 || unsafe(text)) return unsupported;
  if (assignment.note) {
    const note = assignment.note;
    const index = note.lines.findIndex(
      (_, i) => text.trim() === note.ref + "." + (i + 1),
    );
    if (index >= 0) {
      const line = note.lines[index]!;
      if (unsafe(line)) return unsupported;
      return { text: line, status: "quoted" };
    }
    if (text.trim() === "NONE") return { text: missing, status: "uncertain" };
    // Strict full-line responses remain usable from structured adapters.
    try {
      if ((text.match(/"(?:[^"\\]|\\.)*"\s*:/g) ?? []).length !== 3)
        return unsupported;
      const item = extract.parse(JSON.parse(text));
      if (item.ref !== assignment.note.ref) return unsupported;
      if (item.uncertain) return { text: missing, status: "uncertain" };
      if (!assignment.note.lines.includes(item.quote) || unsafe(item.quote))
        return unsupported;
      return { text: item.quote, status: "quoted" };
    } catch {
      return unsupported;
    }
  }
  return { text, status: "suggestion" };
}
// Restrict lexical contradiction checks to exact subject+predicate pairs.
// Different versions, qualifiers or subjects are not enough to infer a conflict.
function polarity(text: string) {
  const s = text.trim().toLowerCase().replace(/[.!]$/, "").replace(/\s+/g, " ");
  const pending = /^(.{1,100}) (is|are) pending$/.exec(s);
  if (pending)
    return {
      key: [pending[1], pending[2], "complete"].join(" "),
      negative: true,
    };
  const en =
    /^(.{1,100}) (is|are) (not )?(ready|available|open|complete|required)$/i.exec(
      s,
    );
  const hi =
    /^(.{1,100}) (ready|available|khula|taiyar|zaroori) (nahi )?hai$/i.exec(s);
  if (en) return { key: [en[1], en[2], en[4]].join(" "), negative: !!en[3] };
  if (hi) return { key: [hi[1], hi[2]].join(" "), negative: !!hi[3] };
}
function conflict(notes: Note[]): Decision | undefined {
  const previous = new Map<
    string,
    { note: Note; negative: boolean; line: string }
  >();
  for (const note of notes) {
    for (const line of note.lines) {
      const claim = polarity(line);
      if (!claim) continue;
      const other = previous.get(claim.key);
      if (other && other.negative !== claim.negative)
        return {
          decision: "conflict",
          refs: Array.from(new Set([other.note.ref, note.ref])),
          reply:
            other.note.label +
            " reports “" +
            other.line +
            "”\n" +
            note.label +
            " reports “" +
            line +
            "”\n\nThe statements conflict. Which should I use?",
        };
      previous.set(claim.key, { note, negative: claim.negative, line });
    }
  }
}
export function combine(
  parts: (Conclusion & { assignment: Assignment; name: string })[],
) {
  const usable = parts.filter(
    (p) => p.status === "suggestion" || p.status === "quoted",
  );
  const [a, b] = usable;
  if (!a) return { decision: "unsupported", reply: missing };
  const describe = (p: typeof a) =>
    p.assignment.note
      ? p.assignment.note.label + " reports “" + p.text + "”"
      : p.text;
  if (parts.length === 1) return { decision: "single", reply: describe(a) };
  if (!b)
    return {
      decision: "partial",
      reply:
        describe(a) +
        "\n\nI couldn’t verify the other contribution. This is a partial answer.",
    };
  const same =
    a.text.trim().replace(/\s+/g, " ") === b.text.trim().replace(/\s+/g, " ");
  if (a.assignment.note && b.assignment.note) {
    const disagreement = conflict([a.assignment.note, b.assignment.note]);
    if (disagreement && "reply" in disagreement) return disagreement;
    if (
      same &&
      a.assignment.note.lines.length === 1 &&
      b.assignment.note.lines.length === 1
    )
      return {
        decision: "agreement",
        reply:
          a.assignment.note.label +
          " and " +
          b.assignment.note.label +
          " both report “" +
          a.text +
          "”",
      };
    return {
      decision: "evidence",
      reply:
        describe(a) +
        "\n" +
        describe(b) +
        "\n\nThese are excerpts from the supplied notes. I can’t independently confirm them.",
    };
  }
  // A proposal is not a source. Competing dates in free-form suggestions
  // need user input, even if both workers sounded certain.
  const iso = /\b\d{4}-\d{2}-\d{2}\b/g;
  if (
    a.assignment.purpose !== "opinion" &&
    (deadline.test(a.text) || deadline.test(b.text)) &&
    new Set([...(a.text.match(iso) ?? []), ...(b.text.match(iso) ?? [])]).size >
      1
  )
    return {
      decision: "conflict",
      reply:
        "The suggested deadlines conflict. Which dated sources should I compare?",
    };
  if (a.assignment.purpose === "opinion")
    return {
      decision: "opinions",
      reply:
        a.name +
        " suggests “" +
        a.text +
        "”\n\n" +
        b.name +
        " suggests “" +
        b.text +
        "”",
    };
  if (same) return { decision: "combined", reply: a.text };
  return {
    decision: "combined",
    reply: "Consideration — " + a.text + "\n\nSuggested next step — " + b.text,
  };
}
