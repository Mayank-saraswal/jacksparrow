import { env } from "@/env";
import { personalExport, ExportLimit } from "@/server/privacy/personal";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { readPart } from "@/server/privacy/export";
export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
export async function GET(req: Request) {
  const { userId } = await auth();
  const q = new URL(req.url).searchParams;
  const id = z.string().uuid().safeParse(q.get("ticket")).data;
  const page = q.get("page");
  if (!userId) return new Response(null, { status: 401, headers });
  if (
    !id ||
    q.getAll("ticket").length !== 1 ||
    q.getAll("page").length > 1 ||
    (page !== null && !/^(0|[1-9]\d{0,2})$/.test(page))
  )
    return new Response(null, { status: 400, headers });
  const start = Number(page ?? 0);
  let part;
  try {
    part = await readPart(userId, id, start);
  } catch {
    return new Response(null, { status: 503, headers });
  }
  if (!part) return new Response(null, { status: 404, headers });
  const { pages } = part;
  const responseHeaders = {
    ...headers,
    "Content-Type": "application/json",
    "Content-Disposition": 'attachment; filename="hedwigs-personal.json"',
    "X-Page-Count": String(pages),
  };
  if (page !== null)
    return new Response(part.body, { headers: responseHeaders });
  const utf = new TextEncoder();
  let index = 0;
  const first = part.body;
  return new Response(
    new ReadableStream({
      async pull(controller) {
        try {
          req.signal.throwIfAborted();
          const text =
            index === 0 ? first : (await readPart(userId, id, index))?.body;
          if (!text) throw Error();
          req.signal.throwIfAborted();
          controller.enqueue(utf.encode((index === 0 ? "[" : ",") + text));
          if (++index === pages) {
            controller.enqueue(utf.encode("]"));
            controller.close();
          }
        } catch {
          controller.error(Error("Export no longer available"));
        }
      },
    }),
    { headers: responseHeaders },
  );
}

const command = z.discriminatedUnion("action", [
  z.object({ version: z.literal(2), action: z.literal("preview") }).strict(),
  z
    .object({
      version: z.literal(2),
      action: z.literal("download"),
      ticket: z.string().uuid(),
      confirm: z.literal("EXPORT_PERSONAL_DATA"),
    })
    .strict(),
]);

async function readCommand(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return;
  const bytes = new Uint8Array(1024);
  let n = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    if (part.value.length + n > bytes.length) {
      await reader.cancel();
      return;
    }
    bytes.set(part.value, n);
    n += part.value.length;
  }
  return command.safeParse(
    JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, n)),
    ),
  ).data;
}

export async function POST(req: Request) {
  const { userId, orgId, sessionId, actor } = await auth();
  const fail = (status: number) => new Response(null, { status, headers });
  if (!userId || !sessionId) return fail(401);
  if (
    actor ||
    orgId ||
    req.headers.get("origin") !== new URL(env.APP_URL).origin ||
    (req.headers.has("sec-fetch-site") &&
      req.headers.get("sec-fetch-site") !== "same-origin")
  )
    return fail(403);
  if (
    req.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    new URL(req.url).search
  )
    return fail(400);
  const data = await readCommand(req).catch(() => undefined);
  if (!data) return fail(400);
  try {
    const result = await personalExport(
      userId,
      sessionId,
      data.action === "download" ? data.ticket : undefined,
    );
    if (!result || req.signal.aborted) return fail(409);
    if (result.preview) return Response.json(result.preview, { headers });
    return new Response(result.body, {
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "Content-Disposition":
          'attachment; filename="hedwigs-personal-v2.json"',
      },
    });
  } catch (e) {
    if (e instanceof ExportLimit) return fail(413);
    // Prisma reports serialization loss as P2034 or as a raw SQLSTATE.
    const conflict = z
      .union([
        z.object({ code: z.literal("P2034") }),
        z.object({
          code: z.literal("P2010"),
          meta: z.object({ code: z.enum(["40001", "40P01"]) }),
        }),
      ])
      .safeParse(e);
    return fail(conflict.success ? 409 : 503);
  }
}
