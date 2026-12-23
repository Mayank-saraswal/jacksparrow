import { auth } from "@clerk/nextjs/server";
import { subscribe } from "@/server/live";
import { db } from "@/server/db";

export const runtime = "nodejs";
export const maxDuration = 125;
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const { userId, orgId } = await auth();
  if (!userId) return new Response(null, { status: 401 });
  const org =
    orgId && (await db.membership.findFirst({ where: { userId, orgId } }))
      ? "org:" + orgId
      : null;
  const encoder = new TextEncoder();
  let stop: () => void = () => undefined;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let done = false;
      const write = (text: string) => {
        if (!done) controller.enqueue(encoder.encode(text));
      };
      write("retry: 2500\n\n");
      const off = subscribe((owner, type) => {
        if (owner === null || owner === userId || owner === org)
          write("data: " + type + "\n\n");
      });
      const beat = setInterval(() => write(": heartbeat\n\n"), 15000);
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
