import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { Provider } from "./pools";
import type { Owner } from "./intent";

type Scope = Owner & {
  kind: "turn" | "work" | "effect" | "memory" | "page" | "adapter";
  root: string;
  version?: number;
  run?: string;
  step?: string;
  signal?: AbortSignal;
  account?: string;
  mutated?: boolean;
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
// The authenticated web request supplies the actor for shared resources.
// It never substitutes for a worker lease or a tool's grant.
type Requester = Owner & { root: string };
const requests = new AsyncLocalStorage<Requester>();
export function withRequester<T>(owner: Owner, fn: () => T) {
  return requests.run({ ...owner, root: randomUUID() }, fn);
}
export function requester() {
  return requests.getStore();
}

type Pool = Exclude<Provider, "model" | "embedding">;
type Operation = "read" | "verify" | "write";
type Ticket = {
  scope: Scope;
  provider: Pool;
  operation: Operation;
  account: string;
  signal: AbortSignal;
  claimed: boolean;
  http: boolean;
  responded?: boolean;
  finishPage: () => Promise<void>;
  failure?: unknown;
};
const tickets = new AsyncLocalStorage<Ticket>();
export class DispatchBlocked extends Error {}
export async function connector<T>(
  provider: Pool,
  operation: Operation,
  call: (signal: AbortSignal) => Promise<T>,
  before?: () => Promise<void>,
  account?: string,
): Promise<T> {
  const scope = currentScope();
  const direct = requester();
  if (!scope && direct)
    return inScope({ ...direct, kind: "adapter" }, () =>
      connector(provider, operation, call, before, account),
    );
  let dispatched = false;
  let ticket: Ticket | undefined;
  try {
    if (!scope) {
      await before?.();
      dispatched = true;
      return await call(AbortSignal.timeout(30000));
    }
    const bucket = account ?? scope.userId;
    const { boundedRead } = await import("./capacity");
    return await boundedRead(
      scope,
      provider,
      scope.root,
      (signal, finishPage) => {
        dispatched = true;
        if (operation === "write") scope.mutated = true;
        ticket = {
          scope,
          provider,
          operation,
          account: bucket,
          signal,
          claimed: false,
          http: false,
          finishPage,
        };
        return tickets.run(ticket, () => call(signal));
      },
      {
        op: operation,
        account: bucket,
        before:
          scope.kind === "turn" && before && scope.check
            ? async () => {
                await before();
                await scope.check?.();
              }
            : (before ?? scope.check),
        observedError: () => ticket?.failure,
      },
    );
  } catch (error) {
    if (operation === "write" && !dispatched && !scope?.mutated)
      throw new DispatchBlocked("Unavailable before dispatch");
    throw error;
  }
}

// Only the first matching API leaf can consume an explicit reservation.
// A composite API or a later page needs admission again. No bearer data
// or provider result is retained in this frame.
export function apiAttempt<T>(
  provider: Pool,
  account: string,
  op: Operation,
  call: () => Promise<T>,
) {
  const ticket = tickets.getStore();
  if (
    ticket &&
    ticket.scope === currentScope() &&
    !ticket.claimed &&
    ticket.provider === provider &&
    ticket.account === account &&
    (ticket.operation === op ||
      (ticket.operation === "verify" && op === "read"))
  ) {
    ticket.claimed = true;
    ticket.signal.throwIfAborted();
    return call();
  }
  return connector(
    provider,
    op,
    () => {
      tickets.getStore()!.claimed = true;
      return call();
    },
    undefined,
    account,
  );
}

// For locally implemented readers that fan out inside a single SDK method.
// Keep the adapter's typed rate-limit response while recording the HTTP
// failure in the circuit. Never retain a body, URL or raw headers.
export async function providerFetch(url: string | URL, init: RequestInit) {
  const ticket = tickets.getStore();
  if (!ticket) {
    if (currentScope()) throw Error("Missing provider admission");
    return fetch(url, init);
  }
  if (ticket.scope !== currentScope()) throw Error("Provider scope changed");
  const request = async (signal: AbortSignal) => {
    const t = tickets.getStore()!;
    t.http = true;
    if (t.scope.kind === "turn") await t.scope.check?.();
    signal.throwIfAborted();
    const response = await fetch(url, {
      ...init,
      signal: init.signal ? AbortSignal.any([signal, init.signal]) : signal,
    });
    t.responded = true;
    if (response.status >= 400) {
      const retry = response.headers.get("retry-after");
      const exhausted =
        t.provider === "github" &&
        response.headers.get("x-ratelimit-remaining") === "0";
      const limited =
        t.provider === "github" &&
        response.status === 403 &&
        (exhausted || retry);
      const reset = exhausted && response.headers.get("x-ratelimit-reset");
      const wait =
        reset && /^\d{1,10}$/.test(reset)
          ? Number(reset) - Math.floor(Date.now() / 1000)
          : 0;
      t.failure = {
        status: limited ? 429 : response.status,
        headers: {
          "retry-after":
            wait > 0 ? String(Math.max(wait, Number(retry) || 0)) : retry,
        },
      };
    }
    return response;
  };
  if (!ticket.http) return request(ticket.signal);
  if (ticket.operation === "write")
    throw Error("Additional write requires separate admission");
  // A completed first page is also the half-open probe. Settle it once
  // before asking for another page, otherwise the probe blocks itself.
  if (ticket.responded) await ticket.finishPage();
  ticket.signal.throwIfAborted();
  return connector(ticket.provider, "read", request, undefined, ticket.account);
}
