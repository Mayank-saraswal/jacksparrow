import {available} from "@/server/privacy/access";
import { auth } from "@clerk/nextjs/server";
import { env } from "@/env";
import { isCloudPlugin } from "@/lib/cloud-request";
import { setCloudKey } from "@/server/corsair";
import { encodeCloudKey } from "@/server/plugins/cloud-key";

const limit = 8192;

async function readKey(request: Request): Promise<unknown> {
  if (!request.body || Number(request.headers.get("content-length")) > limit)
    throw Error("Invalid body");
  const reader = request.body.getReader();
  const bytes = new Uint8Array(limit);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > limit) throw Error("Body too large");
      bytes.set(value, size);
      size += value.byteLength;
    }
    const decoder = new TextDecoder("utf-8", { fatal: true });
    return JSON.parse(decoder.decode(bytes.subarray(0, size))) as unknown;
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

function reply(status: number) {
  return new Response(null, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function changeKey(
  request: Request,
  { params }: { params: Promise<{ plugin: string }> },
) {
  const { plugin } = await params;
  if (!isCloudPlugin(plugin)) return reply(404);
  if (
    request.headers.get("origin") !== new URL(env.APP_URL).origin ||
    new URL(request.url).search
  )
    return reply(403);
  const { userId } = await auth();
  if (!userId) return reply(401);
  if (userId === "default" || userId.startsWith("org:")) return reply(403);

  let key: string | null = null;
  if (request.method === "POST") {
    const type = request.headers.get("content-type")?.split(";")[0];
    if (type?.trim().toLowerCase() !== "application/json") return reply(415);
    try {
      key = encodeCloudKey(plugin, await readKey(request));
    } catch {
      return reply(400);
    }
  } else if (request.method !== "DELETE") return reply(400);

  try {
    if(!await available(userId))return reply(403);
    await setCloudKey(userId, plugin, key);
    return reply(204);
  } catch {
    return reply(503);
  }
}

export { changeKey as POST, changeKey as DELETE };
