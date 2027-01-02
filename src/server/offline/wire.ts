import { createHash } from "node:crypto";
import { isDeepStrictEqual, types } from "node:util";

// Pinned offline MCP subset. No discovery beyond one known schema, transport,
// auth, retries, input requests, extensions or server-provided instructions.
export const protocol = "2026-07-28";
export const toolName = "inventory_stock_v1";
const skuSchema = Object.freeze({ type: "string", pattern: "^P-[0-9]{4}$" });
const countSchema = Object.freeze({
  type: "integer",
  minimum: 0,
  maximum: 999999,
});
const skuPattern = new RegExp(skuSchema.pattern);
export const definition = Object.freeze({
  name: toolName,
  inputSchema: Object.freeze({
    type: "object",
    properties: Object.freeze({ sku: skuSchema }),
    required: Object.freeze(["sku"]),
    additionalProperties: false,
  }),
  outputSchema: Object.freeze({
    type: "object",
    properties: Object.freeze({ sku: skuSchema, count: countSchema }),
    required: Object.freeze(["sku", "count"]),
    additionalProperties: false,
  }),
});

// Hash only the immutable, locally ordered contract. The server cannot choose
// the schema or its digest by reordering fields or advertising annotations.
export const schemaDigest = createHash("sha256")
  .update(JSON.stringify([protocol, definition]))
  .digest("hex");

export type Rpc = {
  method: "POST";
  headers: Record<string, string>;
  body: string;
};
export type Reply = { status: number; contentType: string; body: string };

function reject(): never {
  throw Error("Invalid offline MCP message");
}

function checkId(id: string) {
  if (typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id))
    reject();
}
function checkSku(sku: string) {
  if (typeof sku !== "string" || sku.length !== 6 || !skuPattern.test(sku))
    reject();
}

function request(id: string, args?: { sku: string }): Rpc {
  checkId(id);
  const method = args ? "tools/call" : "tools/list";
  const params = {
    ...(args ? { name: toolName, arguments: args } : {}),
    _meta: {
      "io.modelcontextprotocol/protocolVersion": protocol,
      "io.modelcontextprotocol/clientInfo": {
        name: "hedwigs-offline",
        version: "1.0.0",
      },
      "io.modelcontextprotocol/clientCapabilities": {},
    },
  };
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": protocol,
      "Mcp-Method": method,
      ...(args ? { "Mcp-Name": toolName } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  };
}

export function listRequest(id: string): Rpc {
  return request(id);
}
export function callRequest(id: string, sku: string): Rpc {
  checkSku(sku);
  return request(id, { sku });
}

// Accept only an inert fixture response and compact JSON.stringify encoding.
// Round-trip before projection rejects duplicate keys (even escaped aliases),
// lossy numbers and alternate encodings. Key order in objects is immaterial.
// Never pass parser exceptions, response data or free-form text to a caller.
function decode(reply: Reply, id: string): unknown {
  checkId(id);
  try {
    if (
      types.isProxy(reply) ||
      Object.getPrototypeOf(reply) !== Object.prototype ||
      Reflect.ownKeys(reply).length !== 3
    )
      reject();
    for (const field of ["status", "contentType", "body"]) {
      const descriptor = Object.getOwnPropertyDescriptor(reply, field);
      if (!descriptor?.enumerable || !("value" in descriptor)) reject();
    }
    const { status, contentType, body } = reply;
    if (
      status !== 200 ||
      contentType !== "application/json" ||
      typeof body !== "string" ||
      body.length > 8192 ||
      Buffer.byteLength(body, "utf8") > 8192
    )
      reject();
    const value: unknown = JSON.parse(body);
    if (JSON.stringify(value) !== body) reject();
    return value;
  } catch {
    return reject();
  }
}

export function verifyList(reply: Reply, id: string): void {
  if (
    !isDeepStrictEqual(decode(reply, id), {
      jsonrpc: "2.0",
      id,
      result: { resultType: "complete", tools: [definition] },
    })
  )
    reject();
}

export function readResult(
  reply: Reply,
  id: string,
  sku: string,
): { sku: string; count: number } {
  checkSku(sku);
  const value = decode(reply, id);
  const count = (
    value as { result?: { structuredContent?: { count?: unknown } } } | null
  )?.result?.structuredContent?.count;
  if (
    typeof count !== "number" ||
    !Number.isInteger(count) ||
    count < countSchema.minimum ||
    count > countSchema.maximum
  )
    reject();
  const structuredContent = { sku, count };
  if (
    !isDeepStrictEqual(value, {
      jsonrpc: "2.0",
      id,
      result: {
        resultType: "complete",
        content: [],
        structuredContent,
        isError: false,
      },
    })
  )
    reject();
  return structuredContent;
}
