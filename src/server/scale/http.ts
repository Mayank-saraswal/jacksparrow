import "server-only";
import { randomUUID } from "node:crypto";
import type { TenantRef } from "@/server/corsair";
import {
  currentScope,
  requester,
  inScope,
  connector,
  providerFetch,
} from "./scope";

// Application-owned REST calls that are outside the Corsair SDK.
export function directFetch(
  provider: "mem0" | "cal" | "intercom" | "gmail",
  op: "read" | "write",
  ref: TenantRef,
  url: string,
  init: RequestInit,
  before?: () => Promise<void>,
) {
  const s = currentScope(),
    caller = s ?? requester();
  const userId =
    caller?.userId ?? (ref.kind === "user" ? ref.userId : undefined);
  const workspace = caller?.workspace ?? null;
  if (
    !userId ||
    (ref.kind === "user" ? userId !== ref.userId : workspace !== ref.orgId)
  )
    throw Error("Connector scope changed");
  const run = () =>
    connector(
      provider,
      op,
      () =>
        providerFetch(url, { ...init, redirect: "error", cache: "no-store" }),
      before,
      ref.kind === "user" ? userId : "org:" + ref.orgId,
    );
  return s
    ? run()
    : inScope(
        {
          userId,
          workspace,
          root: caller?.root ?? randomUUID(),
          kind: "adapter",
        },
        run,
      );
}
