import { liveSession } from "@/server/privacy/access";
import { status } from "@/server/scale/intent";
import { z } from "zod";
import { auth } from "@clerk/nextjs/server";
import { subscribe } from "@/server/live";
import { db } from "@/server/db";

export const runtime = "nodejs";
export const maxDuration = 125;
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const { userId, orgId } = await auth();
  if (!userId) return new Response(null, { status: 401 });
  const current = () => liveSession(userId, orgId ?? null);
  const epoch = await current();
  if (!epoch) return new Response(null, { status: 404 });
  const org =
    orgId && (await db.membership.findFirst({ where: { userId, orgId } }))
      ? "org:" + orgId
      : null;
  const requestId = new URL(request.url).searchParams.get("requestId");
  if (requestId) {
    if (!z.string().uuid().safeParse(requestId).success || (orgId && !org))
      return new Response(null, { status: 404 });
    const row = await status(
      { userId, workspace: orgId ?? null },
      requestId.toLowerCase(),
    ).catch(() => undefined);
    if (!row) return new Response(null, { status: 404 });
    // A versioned one-shot SSE hint. Only the authenticated status route returns content.
    const cursor = String(row.version);
    return new Response(
      "retry: 2000\n\n" +
        (request.headers.get("last-event-id") === cursor
          ? ": unchanged\n\n"
          : "id: " + cursor + "\ndata: assistant\n\n"),
      {
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "private, no-store",
        },
      },
    );
  }
  const encoder = new TextEncoder();
  let stop: () => void = () => undefined;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let done = false;
      const write = (text: string) => {
        if (!done) controller.enqueue(encoder.encode(text));
      };
      write("retry: 2500\n\n");
      const pending = new Set<string>();
      let checking = false;
      async function flush() {
        if (done || checking) return;
        checking = true;
        try {
          if (epoch !== (await current())) {
            if (!done) {
              stop();
              controller.close();
            }
            return;
          }
          for (const hint of pending) write(hint);
          pending.clear();
        } catch {
          if (!done) {
            stop();
            controller.close();
          }
        } finally {
          checking = false;
        }
      }
      const off = subscribe((owner, type) => {
        if (owner === null || owner === userId || owner === org) {
          pending.add("data: " + type + "\n\n");
          void flush();
        }
      });
      const beat = setInterval(() => {
        pending.add(": heartbeat\n\n");
        void flush();
      }, 15000);
      // Rotate to revalidate sessions and recover from missed notifications.
      const expiry = setTimeout(() => {
        stop();
        controller.close();
      }, 110000);
      stop = () => {
        done = true;
        off();
        clearInterval(beat);
        clearTimeout(expiry);
        request.signal.removeEventListener("abort", stop);
      };
      request.signal.addEventListener("abort", stop, { once: true });
      if (request.signal.aborted) stop();
    },
    cancel() {
      stop();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
