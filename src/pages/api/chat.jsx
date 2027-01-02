import { gate } from "../../owner/request.mjs";
import { authenticate } from "../../owner/auth.mjs";
import { parse, Stale } from "../../owner/chat.mjs";
import { transact } from "../../owner/room.mjs";

export const config = { api: { bodyParser: false } };
export default async function handler(req, res) {
  const abort = new AbortController();
  const timer = setTimeout(() => {
    abort.abort();
    req.destroy();
  }, 8000);
  req.on("aborted", () => abort.abort());
  res.on("close", () => abort.abort());
  try {
    const ctx = gate(req, res);
    const request = await parse(req);
    const user = await authenticate(
      ctx,
      req.headers.authorization,
      abort.signal,
    );
    const output = await transact(ctx, user, request, abort.signal);
    return res.status(200).json(output);
  } catch (e) {
    if (!res.headersSent && !res.destroyed)
      return res
        .status(e instanceof Stale || e?.code === "55P03" ? 409 : 403)
        .json({ unavailable: true });
  } finally {
    clearTimeout(timer);
  }
}
