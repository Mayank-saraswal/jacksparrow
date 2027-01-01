import "server-only";
import { randomUUID } from "node:crypto";
import * as raw from "@/server/corsair";
import type { CloudPlugin } from "@/lib/cloud-request";
import { apiAttempt, currentScope, inScope, requester } from "./scope";
import { SUPPORTED_PLUGINS } from "./pools";

type Ref = raw.TenantRef;
type Plugin = (typeof SUPPORTED_PLUGINS)[number];
// API operation names are closed application code. Never infer a safe read
// from arbitrary arguments. Unknown verbs get write semantics (no read retry).
const reads = new Set([
  "list",
  "get",
  "search",
  "getAvailability",
  "getCurrent",
  "getDocumentPlaintext",
  "getMany",
  "getRows",
  "identify",
  "searchPage",
]);
function dispatch<T>(
  ref: Ref,
  plugin: Plugin,
  method: string,
  call: () => Promise<T>,
  actor?: string,
) {
  const s = currentScope();
  const caller = s ?? requester();
  const userId =
    caller?.userId ?? actor ?? (ref.kind === "user" ? ref.userId : undefined);
  const workspace =
    caller?.workspace ??
    (caller ? null : ref.kind === "org" ? ref.orgId : null);
  if (
    !userId ||
    (actor && actor !== userId) ||
    (ref.kind === "org" ? ref.orgId !== workspace : ref.userId !== userId)
  )
    throw Error("Connector scope changed");
  const account = ref.kind === "org" ? "org:" + ref.orgId : userId;
  const invoke = () =>
    apiAttempt(
      plugin === "googlecalendar" ? "calendar" : plugin,
      account,
      reads.has(method) ? "read" : "write",
      call,
    );
  return s
    ? invoke()
    : inScope(
        {
          userId,
          workspace,
          kind: "adapter",
          root: caller?.root ?? randomUUID(),
        },
        invoke,
      );
}

// Intercept API leaves only. Keys, connection metadata and the local
// Corsair database are not billable tool calls. Never mutate a cached SDK.
function pluginView<T extends object>(
  plugin: T,
  id: Plugin,
  ref: Ref,
  actor?: string,
): T {
  function api<TApi extends object>(obj: TApi): TApi {
    return new Proxy(obj, {
      get(target, key) {
        const value: unknown = Reflect.get(target, key);
        if (typeof key !== "string" || key === "then") return value;
        if (typeof value === "function")
          return async (...args: unknown[]) =>
            dispatch(
              ref,
              id,
              key,
              () => Reflect.apply(value, target, args) as Promise<unknown>,
              actor,
            );
        return value && typeof value === "object" ? api(value) : value;
      },
    });
  }
  return new Proxy(plugin, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key);
      return key === "api" && value && typeof value === "object"
        ? api(value)
        : value;
    },
  });
}
function view<T extends object>(tenant: T, ref: Ref, actor?: string): T {
  return new Proxy(tenant, {
    get(target, key) {
      const item: unknown = Reflect.get(target, key);
      if (typeof key !== "string" || !item || typeof item !== "object")
        return item;
      const id = SUPPORTED_PLUGINS.find((x) => x === key);
      if (!id) throw Error("Unregistered connector");
      return pluginView(item, id, ref, actor);
    },
  });
}
export function getTenant(userId: string) {
  return view(raw.getTenant(userId), { kind: "user", userId });
}
export function getOrgTenant(orgId: string) {
  return view(raw.getOrgTenant(orgId), { kind: "org", orgId });
}
export function getTenantFor(ref: Ref, actor?: string) {
  return view(raw.getTenantFor(ref), ref, actor);
}
export function getCloudTenant(userId: string, plugin: CloudPlugin) {
  return pluginView(raw.getCloudTenant(userId, plugin), plugin, {
    kind: "user",
    userId,
  });
}
