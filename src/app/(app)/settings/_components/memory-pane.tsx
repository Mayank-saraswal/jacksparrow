"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  describeMemory,
  draftMemory,
  forgetHelp,
  memoryHelp,
  semanticHelp,
  procedureParts,
  workflowHelp,
  kinds,
  type MemoryEdit,
  type MemoryRow,
} from "@/lib/memory-contract";
export function MemoryPane({
  rows,
  workspace,
  pending,
  save,
  forget,
}: {
  rows: MemoryRow[];
  workspace: boolean;
  pending: boolean;
  save: (input: MemoryEdit, done: () => void) => void;
  forget: (input: { id: string; version: number }, done: () => void) => void;
}) {
  const [draft, set] = useState(draftMemory());
  const [status, say] = useState("");
  const reset = (message: string) => {
    set(draftMemory());
    say(message);
  };
  const change = (value: Partial<MemoryEdit>) => {
    say("");
    set({ ...draft, ...value });
  };
  const row = rows.find((r) => r.id === draft.id);
  const stale =
    Boolean(draft.id) &&
    (!row || draft.version !== row.version || !row.available);
  const calendar = row?.audience.startsWith("calendar-");
  function editor() {
    return (
      <form
        className="bg-muted/40 space-y-3 rounded-xl border p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!stale && draft.text.trim())
            save(
              {
                ...draft,
                audience: draft.id
                  ? undefined
                  : workspace
                    ? "workspace"
                    : (draft.audience ?? "personal"),
              },
              () => reset("Saved."),
            );
        }}
      >
        <label className="block font-medium">
          {draft.id ? "Edit memory" : "Add a memory"}
          <Input
            aria-label="Memory text"
            className="mt-2 h-10"
            autoFocus={Boolean(draft.id)}
            value={draft.text}
            placeholder="Something to remember…"
            required
            maxLength={500}
            onChange={(e) => change({ text: e.target.value })}
          />
        </label>
        {!calendar && (
          <>
            <div className="flex flex-wrap gap-3">
              <label>
                Type{" "}
                <select
                  className="bg-card rounded-lg border p-2"
                  value={draft.kind}
                  onChange={(e) =>
                    change({ kind: kinds.find((k) => k === e.target.value) })
                  }
                >
                  {kinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label>
                Keep{" "}
                <select
                  className="bg-card rounded-lg border p-2"
                  value={draft.days ?? ""}
                  onChange={(e) =>
                    change({
                      days:
                        e.target.value === ""
                          ? undefined
                          : Number(e.target.value),
                    })
                  }
                >
                  <option value="">
                    {draft.id ? "Current expiry" : "Until forgotten"}
                  </option>
                  {draft.id && <option value="0">Until forgotten</option>}
                  <option value="7">7 days</option>
                  <option value="30">30 days</option>
                </select>
              </label>
            </div>
            {draft.kind === "procedure" && <p>{workflowHelp}</p>}
            {!draft.id &&
              (workspace ? (
                <p>Just you in this workspace</p>
              ) : (
                <label className="block">
                  Visible to{" "}
                  <select
                    className="bg-card max-w-full rounded-lg border p-2"
                    value={draft.audience ?? "personal"}
                    onChange={(e) =>
                      change({
                        audience:
                          e.target.value === "shared" ? "shared" : "personal",
                      })
                    }
                  >
                    <option value="personal">Hedwigs & linked chats</option>
                    <option value="shared">
                      All private Bots & linked chats
                    </option>
                  </select>
                </label>
              ))}
            <label className="block">
              <input
                type="checkbox"
                checked={draft.candidate}
                onChange={(e) => change({ candidate: e.target.checked })}
              />{" "}
              Tentative · exclude from recall
            </label>
            <label className="block">
              <input
                type="checkbox"
                checked={draft.semantic}
                onChange={(e) => change({ semantic: e.target.checked })}
              />{" "}
              Use semantic search
            </label>
            <p className="text-muted-foreground text-xs leading-5">
              {semanticHelp}
            </p>
          </>
        )}
        {stale && <p role="alert">This note changed. Cancel and reopen it.</p>}
        <div className="flex gap-2">
          <Button
            disabled={
              pending ||
              stale ||
              !draft.text.trim() ||
              (draft.kind === "procedure" && !procedureParts(draft.text))
            }
          >
            Save memory
          </Button>
          {draft.id && (
            <Button type="button" variant="outline" onClick={() => reset("")}>
              Cancel edit
            </Button>
          )}
        </div>
      </form>
    );
  }
  return (
    <section className="space-y-3 text-sm">
      <h2 className="font-serif text-2xl">What Hedwigs remembers</h2>
      <p className="text-muted-foreground leading-6">{memoryHelp}</p>
      {!draft.id && editor()}
      <p className="text-muted-foreground text-xs leading-5">{forgetHelp}</p>
      <p role="status">{status}</p>
      {draft.id && !row && editor()}
      {!rows.length && <p>No saved notes here yet.</p>}
      {rows.map((m) => (
        <article key={m.id} className="space-y-2 rounded-xl border p-3">
          <p className="break-words">{m.text}</p>
          <p className="text-muted-foreground text-xs leading-5">
            {describeMemory(m)}
          </p>
          {draft.id === m.id ? (
            editor()
          ) : (
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={pending || !m.available || !!draft.id}
                onClick={() => {
                  say("");
                  set(draftMemory(m));
                }}
              >
                Edit
              </Button>
              <Button
                variant="ghost"
                disabled={pending || !!draft.id}
                onClick={() => {
                  if (window.confirm("Forget this memory? " + forgetHelp))
                    forget({ id: m.id, version: m.version }, () =>
                      reset("Forgotten locally."),
                    );
                }}
              >
                Forget
              </Button>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
