import { liveSession } from "@/server/privacy/access";
import { z } from "zod";
import { auth } from "@clerk/nextjs/server";
import {
  change,
  changes,
  history,
  roomId,
  RoomError,
  roster,
} from "@/server/bots/rooms";

const respond = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function handle(req: Request, write: boolean) {
  const { userId, orgId } = await auth();
  if (!userId) return respond(null, 401);
  const current = () => liveSession(userId, orgId ?? null);
  const epoch = await current();
  if (!epoch) return respond(null, 403);
  const publish = async (value: unknown) =>
    epoch === (await current()) ? respond(value) : respond(null, 403);
  const o = { userId, workspace: orgId ?? null };
  try {
    if (write) {
      if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
        return respond(null, 415);
      const parsed = changes.safeParse(await req.json().catch(() => null));
      if (!parsed.success) return respond(null, 400);
      return publish({ id: await change(o, parsed.data, epoch) });
    }
    const q = new URL(req.url).searchParams;
    if (!q.has("room")) return publish(await roster(o));
    const key = roomId.safeParse(q.get("room")),
      before = q.get("before"),
      result = q.get("result");
    if (
      result !== null &&
      (before !== null || !z.string().uuid().safeParse(result).success)
    )
      return respond(null, 400);
    if (!key.success || (before !== null && !/^\d{1,18}$/.test(before)))
      return respond(null, 400);
    return publish(
      await history(o, key.data, before ?? undefined, result ?? undefined),
    );
  } catch (e) {
    return respond(
      null,
      e instanceof RoomError
        ? e.status
        : e instanceof Error &&
            "code" in e &&
            (e.code === "P2002" || e.code === "P2010")
          ? 409
          : 503,
    );
  }
}
export const GET = (req: Request) => handle(req, false);
export const POST = (req: Request) => handle(req, true);
