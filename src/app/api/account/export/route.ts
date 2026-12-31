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
