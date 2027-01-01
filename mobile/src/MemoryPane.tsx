import React, { useState } from "react";
import { View } from "react-native";
import { Action, Field, Label, s } from "./theme";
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
} from "../../src/lib/memory-contract";

export function MemoryPane({
  rows,
  pending,
  workspace,
  confirm,
  mutate,
}: {
  rows: MemoryRow[];
  workspace: boolean;
  pending: boolean;
  confirm: (title: string, action: () => void) => void;
  mutate: (path: string, input: unknown, after?: () => void) => Promise<void>;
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
  const row = rows.find((x) => x.id === draft.id);
  const stale =
    !!draft.id && (!row || row.version !== draft.version || !row.available);
  const calendar = row?.audience.startsWith("calendar-");
  const editor = (
    <View style={{ gap: 8 }}>
      <Field
        placeholder="Memory text"
        maxLength={500}
        multiline
        value={draft.text}
        onChangeText={(text) => change({ text })}
      />
      {!calendar && (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Action
              name={"Type · " + draft.kind}
              onPress={() =>
                change({
                  kind: kinds[(kinds.indexOf(draft.kind) + 1) % kinds.length],
                })
              }
            />
            <Action
              name={
                draft.days
                  ? "Keep " + draft.days + " days"
                  : draft.id && draft.days === undefined
                    ? "Current expiry"
                    : "Until forgotten"
              }
              onPress={() =>
                change({
                  days: draft.days === 7 ? 30 : draft.days === 30 ? 0 : 7,
                })
              }
            />
          </View>
          {draft.kind === "procedure" && <Label muted>{workflowHelp}</Label>}
          {!row &&
            (workspace ? (
              <Label>Just you in this workspace</Label>
            ) : (
              <Action
                name={
                  draft.audience === "shared"
                    ? "All private Bots & linked chats"
                    : "Hedwigs & linked chats"
                }
                onPress={() =>
                  change({
                    audience:
                      draft.audience === "shared" ? "personal" : "shared",
                  })
                }
              />
            ))}
          <Action
            name={
              draft.candidate
                ? "Tentative · excluded from recall"
                : "Confirmed note"
            }
            onPress={() => change({ candidate: !draft.candidate })}
          />
          <Action
            name={
              draft.semantic
                ? "Turn off semantic search"
                : "Use semantic search"
            }
            onPress={() => change({ semantic: !draft.semantic })}
          />
          <Label muted style={s.small}>
            {semanticHelp}
          </Label>
        </>
      )}
      {stale && <Label>This note changed. Cancel and reopen it.</Label>}
      <Action
        primary
        name="Save memory"
        disabled={
          pending ||
          stale ||
          !draft.text.trim() ||
          (draft.kind === "procedure" && !procedureParts(draft.text))
        }
        onPress={() =>
          void mutate(
            "assistant.remember",
            {
              ...draft,
              audience: draft.id
                ? undefined
                : workspace
                  ? "workspace"
                  : (draft.audience ?? "personal"),
            },
            () => reset("Saved."),
          )
        }
      />
      {draft.id && <Action name="Cancel edit" onPress={() => reset("")} />}
    </View>
  );
  return (
    <View style={{ gap: 12 }}>
      <Label style={s.heading}>What Hedwigs remembers</Label>
      <Label muted>{memoryHelp}</Label>
      {!row && editor}
      <Label muted style={s.small}>
        {forgetHelp}
      </Label>
      {!!status && <Label>{status}</Label>}
      {!rows.length && <Label muted>No saved notes here yet.</Label>}
      {rows.map((m) => (
        <View key={m.id} style={{ gap: 6 }}>
          <Label>{m.text}</Label>
          <Label muted style={s.small}>
            {describeMemory(m)}
          </Label>
          {row?.id === m.id ? (
            editor
          ) : (
            <View style={s.row}>
              <Action
                name="Edit"
                disabled={pending || !m.available || !!draft.id}
                onPress={() => {
                  say("");
                  set(draftMemory(m));
                }}
              />
              <Action
                name="Forget"
                disabled={pending || !!draft.id}
                onPress={() =>
                  confirm(
                    "Forget this memory? " + forgetHelp,
                    () =>
                      void mutate(
                        "assistant.forget",
                        { id: m.id, version: m.version },
                        () => reset("Forgotten locally."),
                      ),
                  )
                }
              />
            </View>
          )}
        </View>
      ))}
    </View>
  );
}
