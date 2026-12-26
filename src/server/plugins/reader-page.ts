// Count decoded bytes too. Compressed and chunked responses may have no
// useful Content-Length. Never follow provider continuation links.
export async function readPage(response: Response): Promise<unknown> {
  const limit = 128 * 1024;
  const reader = response.body?.getReader();
  if (!reader) throw Error("Missing provider response");
  try {
    if (
      response.status !== 200 ||
      Number(response.headers.get("content-length")) > limit
    )
      throw Error("Unexpected provider response");
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let text = "";
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw Error("Provider response too large");
      text += decoder.decode(value, { stream: true });
    }
    const data: unknown = JSON.parse(text + decoder.decode());
    if (!data || typeof data !== "object")
      throw Error("Invalid provider response");
    return data;
  } catch {
    // JSON parse errors can include fragments of a token response.
    throw Error("Could not verify provider response");
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}
