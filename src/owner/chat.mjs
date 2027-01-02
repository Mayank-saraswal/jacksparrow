import { reminderTime, meridianReply } from "../../src/lib/reminder-time.ts";
import {
  parseRoutine,
  nextLocalRun,
  routineLabel,
} from "../../src/lib/routine.ts";
import { exact, hash, requireCheck } from "./policy.mjs";
export class Stale extends Error {}

export async function parse(req) {
  const limit = Number(req.headers["content-length"]);
  const pieces = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    requireCheck(length <= limit);
    pieces.push(chunk);
  }
  requireCheck(length === limit);
  const raw = new TextDecoder("utf8", { fatal: true }).decode(
    Buffer.concat(pieces),
  );
  const v = JSON.parse(raw);
  requireCheck(JSON.stringify(v) === raw);
  if (v.op === "read" && exact(v, "op")) return v;
  requireCheck(Number.isSafeInteger(v.seq) && v.seq >= 0 && v.seq <= 100);
  if (
    v.op === "erase" &&
    exact(v, "op seq confirm") &&
    v.confirm === "erase this test chat"
  )
    return v;
  requireCheck(
    v.op === "say" &&
      exact(v, "op seq id text zone") &&
      typeof v.id === "string" &&
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v.id) &&
      typeof v.text === "string" &&
      v.text.length <= 500 &&
      v.text.trim() === v.text &&
      !!v.text &&
      !/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e]|https?:|www\.|@|(?:password|otp|token|authorization|secret|passcode)|(?:sk|pk)[_-]|[0-9]{5,}/iu.test(
        v.text,
      ) &&
      typeof v.zone === "string" &&
      /^[a-zA-Z/_+-]{1,55}$/.test(v.zone),
  );
  new Intl.DateTimeFormat("en", { timeZone: v.zone });
  return v;
}
function response({ text, zone }, last, now) {
  const preview = (at) => ({
    answer:
      at <= now
        ? "That time passed. Nothing was scheduled."
        : "Preview only · " +
          new Intl.DateTimeFormat("en-IN", {
            hour: "numeric",
            minute: "2-digit",
            hour12: true,
            weekday: "short",
            day: "numeric",
            month: "short",
            timeZone: zone,
            timeZoneName: "short",
          }).format(at) +
          ". Nothing scheduled.",
  });
  const choice = meridianReply(text);
  if (
    last?.options &&
    last.zone === zone &&
    choice &&
    now - last.time >= 0 &&
    now - last.time <= 300000
  )
    return preview(new Date(last.options[choice]));
  const m = reminderTime(text, zone, now);
  if (m) {
    if ("question" in m) return { answer: m.question };
    if ("options" in m)
      return {
        answer: "AM or PM? You can also reply subah or shaam.",
        options: m.options,
      };
    return preview(m.at);
  }
  const routine = parseRoutine(text);
  if (routine) {
    if ("question" in routine) return { answer: routine.question };
    return {
      answer:
        routineLabel(routine.cadence) +
        " · " +
        preview(
          nextLocalRun(
            routine.cadence,
            routine.hour,
            routine.minute,
            zone,
            now,
          ),
        ).answer,
    };
  }
  if (/^prepare an email[.!]?$/i.test(text))
    return {
      answer:
        "Example only · No email account connected.\n\nTo · Mira at example.test\n\nSubject · Review\n\nBody · Shall we meet on Friday?\n\nSending and approvals are disabled.",
    };
  return {
    answer:
      "Saved to your private test chat. AI and actions are off. Try “Kal Sam ke saath 6 baje reminder” or “Remind me every Friday at 5 PM to plan next week”.",
  };
}

export function next(row, v) {
  const { seq, turns } = row;
  const snapshot = () => ({
    seq,
    messages: turns.flatMap((t) => [
      { role: "user", content: t.text },
      { role: "assistant", content: t.answer },
    ]),
  });
  if (v.op === "read") return { output: snapshot() };
  const digest = hash(JSON.stringify([v.seq, v.text, v.zone]));
  if (v.op === "say") {
    const previous = turns.find((t) => t.id === v.id);
    if (previous) {
      if (previous.digest !== digest || seq !== v.seq + 1) throw new Stale();
      return { output: { seq, answer: previous.answer } };
    }
  }
  if (v.seq !== seq || seq >= 100) throw new Stale();
  if (v.op === "erase")
    return { write: [], output: { seq: seq + 1, messages: [] } };
  if (turns.length >= 32 || seq >= 99) throw new Stale();
  const now = new Date();
  const result = response(v, turns.at(-1), now);
  return {
    write: [
      ...turns,
      {
        id: v.id,
        text: v.text,
        zone: v.zone,
        time: now.getTime(),
        digest,
        ...result,
      },
    ],
    output: { seq: seq + 1, answer: result.answer },
  };
}
