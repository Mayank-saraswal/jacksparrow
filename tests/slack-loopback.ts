import { createServer } from "node:http";
import { once } from "node:events";

// Exercise the real POST handler over HTTP without a hosted enrollment.
// Capture only this loopback client before the fixture forbids provider fetches.
const local = globalThis.fetch;
export async function listen(handler: (req: Request) => Promise<Response>) {
  if (
    process.env.NODE_ENV !== "test" ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:\d+\/hedwigs_test\w+$/.test(
      process.env.TEST_DATABASE_URL ?? "",
    )
  )
    throw Error("fixture only");
  let lose = false;
  const server = createServer((req, out) => {
    void (async () => {
      try {
        const chunks: Buffer[] = [];
        for await (const buf of req) chunks.push(buf as Buffer);
        const response = await handler(
          new Request(origin + "/api/webhooks/corsair", {
            method: "POST",
            body: Buffer.concat(chunks),
            headers: req.headers as Record<string, string>,
          }),
        );
        if (lose) {
          lose = false;
          out.destroy();
          return;
        }
        out.writeHead(response.status, Object.fromEntries(response.headers));
        out.end(Buffer.from(await response.arrayBuffer()));
      } catch {
        out.destroy();
      }
    })();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error("No loopback");
  const origin = "http://127.0.0.1:" + addr.port;
  return {
    loseNext() {
      lose = true;
    },
    async post(request: Request) {
      const res = await local(origin + "/api/webhooks/corsair", {
        method: "POST",
        body: await request.arrayBuffer(),
        headers: request.headers,
        redirect: "error",
      });
      await res.arrayBuffer();
      return res;
    },
    async close() {
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}
