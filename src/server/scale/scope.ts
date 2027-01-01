import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Owner } from "./intent";

type Scope = Owner & {
  kind: "turn" | "work" | "effect" | "memory" | "page" | "adapter";
  root: string;
  version?: number;
  run?: string;
  step?: string;
  signal?: AbortSignal;
  account?: string;
  check?: () => Promise<void>;
};
const scopes = new AsyncLocalStorage<Scope>();
export const currentScope = () => scopes.getStore();
export const inScope = <T>(scope: Scope, fn: () => T) => scopes.run(scope, fn);
export function inStep<T>(
  step: string,
  signal: AbortSignal,
  account: string | undefined,
  check: () => Promise<void>,
  fn: () => T,
) {
  const s = currentScope();
  return s
    ? inScope(
        {
          ...s,
          step,
          account,
          check,
          signal: s.signal ? AbortSignal.any([signal, s.signal]) : signal,
        },
        fn,
      )
    : fn();
}

// Caller-owned maintenance jobs join an existing assistant budget when nested.
export function adapter<T>(owner: Owner, root: string, fn: () => T) {
  const s = currentScope();
  if (s && (s.userId !== owner.userId || s.workspace !== owner.workspace))
    throw Error("Scope changed");
  return s ? fn() : inScope({ ...owner, kind: "adapter", root }, fn);
}
export class DispatchBlocked extends Error {}
export async function connector<T>(
  provider: "calendar" | "gmail" | "outlook" | "github" | "jobs",
  operation: "read" | "verify" | "write",
  call: (signal: AbortSignal) => Promise<T>,
  before?: () => Promise<void>,
) {
  const scope = currentScope();
  let dispatched = false;
  const send = (signal: AbortSignal) => {
    dispatched = true;
    return call(signal);
  };
  try {
    if (!scope) {
      await before?.();
      return send(AbortSignal.timeout(30000));
    }
    const { boundedRead } = await import("./capacity");
    return await boundedRead(scope, provider, scope.root, send, {
      op: operation,
      before: before ?? scope.check,
    });
  } catch (error) {
    if (operation === "write" && !dispatched)
      throw new DispatchBlocked("Unavailable before dispatch");
    throw error;
  }
}
