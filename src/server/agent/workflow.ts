import { createHash } from "node:crypto";
import { z } from "zod";

// The orchestrator can vary the work, never the authorization or resource limits.
export const wantsGraph = (goal: string) =>
  (/^(?:please )?(?:research|analy[sz]e|compare|investigate|research karo|pehle)\b/i.test(
    goal,
  ) &&
    /\b(?:then|phir|uske baad|after that|finally)\b/i.test(goal) &&
    /\b(?:verify|cross[- ]check|summari[sz]e|prioriti[sz]e|synthesi[sz]e|summary banao|verify karo)\b/i.test(
      goal,
    ) &&
    !/\b(?:draft|send|post|book|create|cancel|delete|bhej\w*)\b/i.test(goal)) ||
  /\b(?:plan and (?:execute|research|analy[sz]e)|multi[- ]step (?:research|report|analysis)|step by step research|plan bana(?:o|kar| ke) (?:aur )?(?:research|analy[sz]e|compare|check))\b/i.test(
    goal,
  ) ||
  (/\b(?:in the background|while i.m away|deep research|detailed report|background mein)\b/i.test(
    goal,
  ) &&
    /\b(?:then|after that|finally|verify|phir|uske baad)\b/i.test(goal));
export const graphBudget = 20;
const id = z.number().int().min(1).max(8);
const source = z.string().regex(/^[a-z]{1,32}$/);
const node = z
  .object({
    id,
    role: z.enum(["reader", "analysis", "synthesis", "verification"]),
    objective: z.string().trim().min(1).max(300),
    scope: z.array(source).max(4),
    dependsOn: z.array(id).max(4),
  })
  .strict();
export const proposal = z
  .object({ nodes: z.array(node).min(3).max(8) })
  .strict();
type Node = z.infer<typeof node>;
const reason = z.enum([
  "initial",
  "invalid_plan",
  "insufficient_evidence",
  "verification_failed",
]);
const hex = z.string().regex(/^[0-9a-f]{64}$/);
const plan = z
  .object({
    format: z.literal("graph-v1"),
    revision: z.number().int().min(1).max(2),
    reason,
    nodes: z.array(node).max(8),
    seal: hex,
  })
  .strict();
export type Plan = z.infer<typeof plan>;
const evidence = z
  .object({
    id,
    revision: z.number().int(),
    attempt: z.number().int().positive().max(graphBudget),
    summary: z.string().trim().min(1).max(3200),
    // Set only by the tool executor. Never parsed from the reader's answer.
    observation: z.string().min(1).max(512).optional(),
    tools: z.array(z.string().max(64)).max(4),
    status: z.literal("complete"),
    seal: hex,
  })
  .strict();
type Evidence = z.infer<typeof evidence>;
const checkpoint = z.object({
  plan,
  notes: z.array(evidence).max(7).default([]),
  progress: z.number().int().min(0),
  steps: z.number().int().min(1),
  sources: z.array(source).max(12),
  accounts: z.record(z.string(), z.string()),
  selected: z.string().optional(),
});
export class InvalidGraph extends Error {}
function requireGraph(valid: unknown): asserts valid {
  if (!valid) throw new InvalidGraph("Invalid workflow checkpoint");
}
const digest = (values: unknown[]) =>
  createHash("sha256").update(JSON.stringify(values)).digest("hex");
export type Boundary = {
  userId: string;
  conversationId?: string | null;
  workspace?: string | null;
  goal: string;
};
function seal(
  boundary: Boundary,
  sources: string[],
  accounts: Record<string, string>,
  selected: string | undefined,
  revision: number,
  why: Plan["reason"],
  nodes: Node[],
) {
  return digest([
    boundary.userId,
    boundary.workspace ?? null,
    boundary.conversationId ?? null,
    boundary.goal,
    sources,
    Object.entries(accounts).sort(),
    selected,
    revision,
    why,
    nodes.map((n) => [n.id, n.role, n.scope, n.dependsOn, n.objective]),
  ]);
}
export function makePlan(
  boundary: Boundary,
  sources: string[],
  accounts: Record<string, string>,
  selected?: string,
  revision = 1,
  why: Plan["reason"] = "initial",
  nodes: Node[] = [],
): Plan {
  return {
    format: "graph-v1",
    revision,
    reason: why,
    nodes,
    seal: seal(boundary, sources, accounts, selected, revision, why, nodes),
  };
}
export function isGraph(scope: unknown) {
  return (
    (scope as { plan?: { format?: unknown } } | null)?.plan?.format ===
    "graph-v1"
  );
}

// Sort independently of model order. Every branch must reach the sole synthesis,
// and only the final, tool-free reviewer may release that synthesis.
export function validateNodes(raw: unknown, sources: string[]) {
  const parsed = proposal.safeParse(raw);
  requireGraph(parsed.success);
  const { nodes } = parsed.data;
  const pending = new Map(nodes.map((n) => [n.id, n]));
  requireGraph(pending.size === nodes.length);
  const ordered: Node[] = [];
  const depth = new Map<number, number>();
  const covered = new Set<string>();
  while (pending.size) {
    const n = [...pending.values()].find((n) =>
      n.dependsOn.every((d) => depth.has(d)),
    );
    requireGraph(n);
    requireGraph(new Set(n.dependsOn).size === n.dependsOn.length);
    pending.delete(n.id);
    const level = 1 + Math.max(0, ...n.dependsOn.map((d) => depth.get(d)!));
    const children = nodes.filter((c) => c.dependsOn.includes(n.id));
    requireGraph(level <= 6 && children.length <= 4);
    depth.set(n.id, level);
    if (n.role === "reader") {
      requireGraph(n.scope.length && !n.dependsOn.length);
      for (const s of n.scope) {
        requireGraph(sources.includes(s) && !covered.has(s));
        covered.add(s);
      }
    } else requireGraph(!n.scope.length);
    if (n.role === "verification") {
      requireGraph(
        children.length === 0 &&
          n.dependsOn.length === 1 &&
          ordered.some(
            (o) => o.id === n.dependsOn[0] && o.role === "synthesis",
          ),
      );
    } else if (n.role === "synthesis") {
      requireGraph(
        n.dependsOn.length &&
          children.length === 1 &&
          children[0]!.role === "verification",
      );
    } else requireGraph(children.length > 0);
    ordered.push(n);
  }
  requireGraph(
    nodes.filter((n) => n.role === "verification").length === 1 &&
      nodes.filter((n) => n.role === "synthesis").length === 1 &&
      sources.every((s) => covered.has(s)),
  );
  return ordered;
}
function sign(
  taskId: string,
  plan: Plan,
  prior: Evidence[],
  e: Omit<Evidence, "seal">,
) {
  return digest([
    taskId,
    plan.seal,
    prior.at(-1)?.seal,
    e.id,
    e.revision,
    e.attempt,
    e.summary,
    e.tools,
    e.status,
    // Keep previous, unannotated checkpoints readable.
    ...(e.observation === undefined ? [] : [e.observation]),
  ]);
}

export function readGraph(
  task: Boundary & {
    id: string;
    scope: unknown;
    attempts: number;
    budget: number;
  },
  sources: string[],
  toolSource: (name: string) => string | undefined,
) {
  const parsed = checkpoint.safeParse(task.scope);
  requireGraph(
    parsed.success &&
      task.budget === graphBudget &&
      task.attempts <= graphBudget,
  );
  const {
    plan,
    notes,
    accounts,
    selected,
    progress,
    steps,
    sources: saved,
  } = parsed.data;
  const { revision, reason, nodes } = plan;
  // Before calling a model, reserve enough remaining attempts to finish even
  // the shortest legal plan. Running out after a reclaim cannot skip review.
  const remaining = task.budget - task.attempts + 1;
  requireGraph(remaining >= (nodes.length ? nodes.length - notes.length : 4));
  requireGraph(
    (reason === "initial") === (revision === 1) &&
      saved.join() === sources.join() &&
      steps === nodes.length + 1 &&
      progress === notes.length + Number(Boolean(nodes.length)),
  );
  requireGraph(
    plan.seal ===
      seal(task, sources, accounts, selected, revision, reason, nodes),
  );
  if (nodes.length)
    requireGraph(
      validateNodes({ nodes }, sources).every((n, i) => n.id === nodes[i]?.id),
    );
  notes.forEach((e, i) => {
    const n = nodes[i];
    requireGraph(n);
    requireGraph(
      e.id === n.id &&
        e.revision === revision &&
        e.attempt < task.attempts &&
        (notes[i - 1]?.attempt ?? 0) < e.attempt &&
        e.seal === sign(task.id, plan, notes.slice(0, i), e),
    );
    if (e.observation !== undefined)
      requireGraph(n.role === "reader" && e.tools.length === 1);
    const checked = e.tools.map(toolSource);
    requireGraph(
      checked.every((s) => s && n.scope.includes(s)) &&
        n.scope.every((s) => checked.includes(s)),
    );
  });
  const next = nodes[notes.length];
  requireGraph(!nodes.length || next);
  const child = next ?? {
    id: 0,
    role: "planner" as const,
    dependsOn: [] as number[],
    scope: [] as string[],
    objective: "",
  };
  const inputs = notes.filter(
    (e) => child.role === "verification" || child.dependsOn.includes(e.id),
  );
  const session = {
    id: child.id,
    role: child.role,
    scope: child.scope,
    dependsOn: child.dependsOn,
    revision,
    seconds: 45,
    maxOutputTokens: 1800,
    reason,
  };
  const checkpointFor = (next: Plan, items: Evidence[]) => ({
    plan: next,
    notes: items,
    progress: items.length + Number(Boolean(next.nodes.length)),
    steps: next.nodes.length + 1,
  });
  return {
    child,
    inputs,
    session,
    notes,
    accounts,
    maxNodes: Math.min(8, remaining - 1),
    planned: (raw: unknown) => {
      const validated = validateNodes(raw, sources);
      requireGraph(validated.length < remaining);
      return checkpointFor(
        makePlan(
          task,
          sources,
          accounts,
          selected,
          revision,
          reason,
          validated,
        ),
        [],
      );
    },
    revise: (why: Exclude<Plan["reason"], "initial">) => {
      requireGraph(revision < 2 && task.attempts + 4 <= task.budget);
      return checkpointFor(
        makePlan(task, sources, accounts, selected, revision + 1, why),
        [],
      );
    },
    complete: (summary: string, tools: string[], observation?: string) => {
      const item = {
        id: child.id,
        revision,
        attempt: task.attempts,
        summary,
        ...(observation ? { observation } : {}),
        tools,
        status: "complete" as const,
      };
      const proof = evidence.parse({
        ...item,
        seal: sign(task.id, plan, notes, item),
      });
      return checkpointFor(plan, [...notes, proof]);
    },
  };
}
export type GraphStep = ReturnType<typeof readGraph>;
