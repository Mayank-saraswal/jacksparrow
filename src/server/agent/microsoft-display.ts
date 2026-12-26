import { z } from "zod";
import type { MicrosoftRequest } from "@/lib/microsoft-request";

const page = z.object({
  value: z.array(z.unknown()).max(6),
  "@odata.nextLink": z.string().trim().min(1).max(8192).optional(),
  "@odata.count": z.int().nonnegative().optional(),
});
const name = z
  .string()
  .max(1024)
  .refine((value) => value.trim().length > 0);
const item = z.object({ name, folder: z.object({}).optional() });
const workspace = z.object({ name });
// Graph returns wall-clock fields separately from their zone. Only compare
// fixed-width UTC values so the 100 ns precision survives window boundaries.
const point = z.object({
  dateTime: z.iso
    .datetime({ local: true })
    .refine((value) => /T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?$/.test(value))
    .transform((value) => {
      const [whole, fraction = ""] = value.split(".");
      return whole + "." + fraction.padEnd(7, "0");
    }),
  timeZone: z.literal("UTC"),
});
const event = z.discriminatedUnion("isCancelled", [
  z.object({ isCancelled: z.literal(true) }),
  z.object({
    isCancelled: z.literal(false),
    subject: z.string().max(1024),
    start: point,
    end: point,
  }),
]);

// Web renders Markdown and Expo linkifies plain URLs. Treat provider names
// as labels only. Hide unsafe labels entirely instead of joining fragments.
function label(value: string, hi: boolean) {
  if (!value.trim()) return hi ? "Bina title" : "Untitled";
  // Underscores inside words cannot open or close Markdown emphasis.
  if (
    !/^[\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Emoji_Modifier} .,'()–_&!+%-]+$/u.test(
      value,
    ) ||
    /www\.|(?<![\p{L}\p{M}\p{N}])_|_(?![\p{L}\p{M}\p{N}])/iu.test(value)
  )
    return hi ? "Naam chhupaya gaya" : "Name hidden";
  const chars = Array.from(value.trim());
  return (
    "“" + chars.slice(0, 80).join("") + (chars.length > 80 ? "…" : "") + "”"
  );
}

function calendar(rows: unknown[], now: Date, timeZone: string, hi: boolean) {
  const stamp = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  const from = now.toISOString().replace("Z", "0000");
  const until = new Date(+now + 86_400_000).toISOString().replace("Z", "0000");
  const local = (utc: string) => stamp.format(Date.parse(utc + "Z"));
  return rows
    .flatMap((raw) => {
      const e = event.parse(raw);
      if (e.isCancelled) return [];
      const start = e.start.dateTime;
      const end = e.end.dateTime;
      if (end <= start) throw Error("Invalid Outlook interval");
      if (end <= from || start >= until) return [];
      return [{ start, end, subject: e.subject }];
    })
    .sort(
      (a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end),
    )
    .map(({ start, end, subject }) => {
      const first = start <= from ? (hi ? "Abhi" : "Now") : local(start);
      return first + "–" + local(end) + " · " + label(subject, hi);
    });
}

export function microsoftDisplay(
  { plugin, hinglish: hi }: MicrosoftRequest,
  raw: unknown,
  now: Date,
  timeZone: string,
): string {
  const data = page.parse(raw);
  const count = data["@odata.count"] ?? data.value.length;
  if (count < data.value.length) throw Error("Inconsistent page count");
  let heading: string;
  let lines: string[];
  if (plugin === "onedrive") {
    heading = hi
      ? "OneDrive · Root files aur folders"
      : "OneDrive · Root files and folders";
    lines = data.value.map((row) => {
      const { name, folder } = item.parse(row);
      return (folder ? "Folder" : "File") + " · " + label(name, hi);
    });
  } else if (plugin === "powerbi") {
    heading = "Power BI · Workspaces";
    lines = data.value.map(
      (row) => "Workspace · " + label(workspace.parse(row).name, hi),
    );
  } else {
    heading =
      "Outlook Calendar · " +
      (hi ? "Agle 24 ghante" : "Next 24 hours") +
      " · " +
      timeZone;
    lines = calendar(data.value, now, timeZone, hi);
  }
  const result = [heading, ...lines.slice(0, 5).map((line) => "• " + line)];
  if (
    data["@odata.nextLink"] ||
    count > data.value.length ||
    data.value.length > 5
  )
    result.push(
      hi
        ? "Adhuri list · aur entries ho sakti hain."
        : "Partial list · more entries may be available.",
    );
  else if (!lines.length)
    result.push(hi ? "Koi entry nahi mili." : "No entries found.");
  return result.join("\n\n");
}
