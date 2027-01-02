import { describe, expect, it, vi } from "vitest";
import {
  callRequest,
  definition,
  listRequest,
  protocol,
  readResult,
  schemaDigest,
  toolName,
  verifyList,
  type Reply,
} from "./wire";

const id = "call:5a4b6_001";
const sku = "P-0123";
const envelope = { jsonrpc: "2.0", id };
const list = { resultType: "complete", tools: [definition] };
const result = {
  resultType: "complete",
  content: [],
  structuredContent: { sku, count: 17 },
  isError: false,
};
const raw = (body: string): Reply => ({
  status: 200,
  contentType: "application/json",
  body,
});
const success = (value: unknown) =>
  raw(JSON.stringify({ ...envelope, result: value }));
const invalid = /^Invalid offline MCP message$/;

describe("offline inventory wire contract", () => {
  it("pins both schemas and mirrors the dated POST fields", () => {
    expect(protocol).toBe("2026-07-28");
    expect(toolName).toBe("inventory_stock_v1");
    expect(schemaDigest).toBe(
      "64eee94f9d9067539bfd8c002728a422f5e664f2a8d713f448180251455e6eea",
    );
    expect(Object.isFrozen(definition.outputSchema.properties.count)).toBe(
      true,
    );
    expect(Object.isFrozen(definition.inputSchema.required)).toBe(true);
    const _meta = {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": {
        name: "hedwigs-offline",
        version: "1.0.0",
      },
      "io.modelcontextprotocol/clientCapabilities": {},
    };
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2026-07-28",
    };
    expect(listRequest(id)).toStrictEqual({
      method: "POST",
      headers: { ...headers, "Mcp-Method": "tools/list" },
      body: JSON.stringify({
        ...envelope,
        method: "tools/list",
        params: { _meta },
      }),
    });
    expect(callRequest(id, sku)).toStrictEqual({
      method: "POST",
      headers: { ...headers, "Mcp-Method": "tools/call", "Mcp-Name": toolName },
      body: JSON.stringify({
        ...envelope,
        method: "tools/call",
        params: { name: toolName, arguments: { sku }, _meta },
      }),
    });
  });

  it("accepts one exact tool, bounded counts including zero, and reordered object keys", () => {
    expect(verifyList(success(list), id)).toBeUndefined();
    for (const count of [0, 1, 999999]) {
      const reply = raw(
        JSON.stringify({
          result: { ...result, structuredContent: { count, sku } },
          id,
          jsonrpc: "2.0",
        }),
      );
      expect(readResult(reply, id, sku)).toStrictEqual({ sku, count });
    }
    expect(() => readResult(success(list), id, sku)).toThrow(invalid);
    expect(() => verifyList(success(result), id)).toThrow(invalid);
  });

  it("requires supported identifiers and exact ASCII SKUs before encoding or accepting data", () => {
    for (const bad of [
      "",
      "a".repeat(129),
      "x\r\nY",
      " call",
      "a:b/",
      "🟢",
      1 as unknown as string,
    ]) {
      expect(() => listRequest(bad)).toThrow(invalid);
      expect(() => callRequest(bad, sku)).toThrow(invalid);
      expect(() => readResult(success(result), bad, sku)).toThrow(invalid);
      expect(() => verifyList(success(list), bad)).toThrow(invalid);
    }
    for (const bad of [
      "p-0000",
      "P-1",
      "P-12345",
      "P-000０",
      "P-1234\n",
      "P-12\0x",
      ["P-1000"] as unknown as string,
    ]) {
      expect(() => callRequest(id, bad)).toThrow(invalid);
      expect(() =>
        readResult(
          success({ ...result, structuredContent: { sku: bad, count: 1 } }),
          id,
          bad,
        ),
      ).toThrow(invalid);
    }
  });

  it("refuses new tool authority, pagination, metadata, schema drift or request continuations", () => {
    const { inputSchema, outputSchema } = definition;
    for (const unsafe of [
      { name: "inventory_write_v1" },
      { annotations: { readOnlyHint: true, idempotentHint: true } },
      { description: "synthetic-private-canary" },
      { _meta: { trust: true } },
      { inputSchema: { ...inputSchema, additionalProperties: true } },
      {
        inputSchema: {
          ...inputSchema,
          properties: {
            sku: {
              ...inputSchema.properties.sku,
              "x-mcp-header": "authorization",
            },
          },
        },
      },
      { inputSchema: { ...inputSchema, required: [] } },
      {
        outputSchema: {
          ...outputSchema,
          properties: { ...outputSchema.properties, count: { type: "number" } },
        },
      },
      { outputSchema: { ...outputSchema, required: ["sku"] } },
    ]) {
      expect(() =>
        verifyList(
          success({ ...list, tools: [{ ...definition, ...unsafe }] }),
          id,
        ),
      ).toThrow(invalid);
    }
    for (const override of [
      { tools: [] },
      { tools: [definition, definition] },
      { nextCursor: "hidden" },
      { cacheScope: "public" },
      { _meta: { scope: "unrestricted" } },
      { resultType: "input_required", inputRequests: {} },
    ])
      expect(() => verifyList(success({ ...list, ...override }), id)).toThrow(
        invalid,
      );
  });

  it("accepts only a matching confirmed structured result without external text", () => {
    for (const count of [-1, 1.5, 1000000, null, true, [], "17", undefined]) {
      expect(() =>
        readResult(
          success({ ...result, structuredContent: { sku, count } }),
          id,
          sku,
        ),
      ).toThrow(invalid);
    }
    for (const change of [
      { isError: true },
      { isError: undefined },
      { resultType: undefined },
      { resultType: "input_required" },
      { requestState: "synthetic-private-canary" },
      { _meta: {} },
      { content: undefined },
      { content: [{ type: "text", text: "Count is 17" }] },
      { structuredContent: { sku, count: 17, send: true } },
      { structuredContent: { sku: "P-0124", count: 17 } },
      { structuredContent: null },
    ])
      expect(() =>
        readResult(success({ ...result, ...change }), id, sku),
      ).toThrow(invalid);
  });

  it("rejects hidden duplicate keys, lossy numeric encodings and prototype fields", () => {
    const { body } = success(result);
    for (const word of [
      body.replace('"id":', '"id":"other","id":'),
      body.replace('"count":', '"count":2,"count":'),
      body.replace('"count":', '"co\\u0075nt":2,"count":'),
      body.replace('"count":17', '"count":17.000000000000000000001'),
      body.replace('"count":17', '"count":1e-1000'),
      body.replace('"sku":', '"__proto__":{"scope":"other"},"sku":'),
      body.replace('"sku":', '"constructor":{"prototype":{}},"sku":'),
    ])
      expect(() => readResult(raw(word), id, sku)).toThrow(invalid);
    const duplicate = success(list).body.replace(
      '"maximum":999999',
      '"maximum":0,"maximum":999999',
    );
    expect(() => verifyList(raw(duplicate), id)).toThrow(invalid);
  });

  it("rejects wrong envelopes, redirects, malformed bodies, streams and extra headers", () => {
    for (const payload of [list, result]) {
      const reply = success(payload);
      for (const v of [
        { ...reply, status: 302 },
        { ...reply, status: 202 },
        { ...reply, status: 401 },
        { ...reply, headers: { location: "https://fixture.invalid" } },
        { ...reply, contentType: "text/event-stream" },
        { ...reply, contentType: "application/json\r\n" },
        raw("synthetic-private-canary"),
        raw("null"),
        raw("[]"),
        raw(reply.body + reply.body),
        raw(JSON.stringify([{ ...envelope, result: payload }])),
        ...[
          { id: 0 },
          { id: null },
          { id: "other" },
          { jsonrpc: "1.0" },
          { error: {} },
          { _meta: { protocolVersion: "other" } },
        ].map((change) =>
          raw(JSON.stringify({ ...envelope, result: payload, ...change })),
        ),
      ]) {
        expect(() => verifyList(v, id)).toThrow(invalid);
        expect(() => readResult(v, id, sku)).toThrow(invalid);
      }
    }
  });

  it("checks the UTF-8 byte limit before JSON.parse, ignores no hidden transport attributes", () => {
    const access = vi.fn(() => {
      throw Error("synthetic-private-canary");
    });
    const getter = Object.defineProperty(success(result), "body", {
      get: access,
    });
    const extra = Object.defineProperty(success(result), "headers", {
      value: {},
    });
    const inherited = Object.setPrototypeOf(success(result), {
      redirect: true,
    }) as Reply;
    const proxy = new Proxy(success(result), { get: access });
    const parse = vi.spyOn(JSON, "parse");
    try {
      for (const v of [
        getter,
        extra,
        inherited,
        proxy,
        raw("x".repeat(8193)),
        raw("界".repeat(2800)),
      ]) {
        expect(() => readResult(v, id, sku)).toThrow(invalid);
      }
      expect(parse).not.toHaveBeenCalled();
      expect(access).not.toHaveBeenCalled();
    } finally {
      parse.mockRestore();
    }
  });
});
