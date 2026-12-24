"use client";
import { useState } from "react";
import { api } from "@/trpc/react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
export function Personal() {
  const list = api.assistant.list.useQuery(),
    memories = api.assistant.memories.useQuery();
  const links = api.channels.links.useQuery();
  const prefs = list.data?.prefs;
  const update = api.assistant.preferences.useMutation({
    onSuccess: async () => {
      await list.refetch();
    },
  });
  const [id, setId] = useState<string>();
  const [text, setText] = useState("");
  const save = api.assistant.remember.useMutation({
    onSuccess: () => {
      setId(undefined);
      setText("");
      void memories.refetch();
    },
  });
  const remove = api.assistant.forget.useMutation({
    onSuccess: () => void memories.refetch(),
  });
  return (
    <section className="mb-10 space-y-4 text-sm">
      <h1 className="font-serif text-4xl tracking-tight">Personal settings</h1>
      <label className="block">
        <input
          type="checkbox"
          disabled={update.isPending}
          checked={prefs?.notify ?? true}
          onChange={(e) => update.mutate({ notify: e.target.checked })}
        />{" "}
        Show new Activity updates in chat
      </label>
      <div>
        <label className="flex cursor-pointer items-start gap-2">
          <input
            className="mt-1"
            type="checkbox"
            aria-describedby="scheduled-mail-help"
            disabled={!list.data || update.isPending}
            checked={prefs?.scheduledMailAlerts ?? false}
            onChange={(e) =>
              update.mutate({ scheduledMailAlerts: e.target.checked })
            }
          />
          Alert me when a scheduled email needs review
        </label>
        <p
          id="scheduled-mail-help"
          className="text-muted-foreground mt-1 pl-5 text-xs leading-5"
        >
          If Gmail can’t confirm a send, show one notice in Activity. No email
          details or linked chat alerts.
        </p>
      </div>
      <label className="block">
        Offline notifications
        <select
          className="bg-card ml-2 rounded-lg border p-2"
          value={prefs?.deliveryLinkId ?? ""}
          onChange={(e) =>
            update.mutate({ deliveryLinkId: e.target.value || null })
          }
        >
          <option value="">Activity only</option>
          {links.data?.map((link) => (
            <option key={link.id} value={link.id}>
              {link.channel} · {link.externalChatId.slice(-4)}
            </option>
          ))}
        </select>
      </label>
      <p className="text-muted-foreground text-xs">
        Link a private chat below to receive reminder text and alerts for new
        reports or monitor changes. Message charges may apply.
      </p>
      <label className="block">
        <input
          type="checkbox"
          disabled={update.isPending}
          checked={prefs?.recall ?? false}
          onChange={(e) => update.mutate({ recall: e.target.checked })}
        />{" "}
        Search my existing Mem0 memories
      </label>
      <p className="text-muted-foreground text-xs">
        When enabled, your query and account ID go to Mem0 if configured.
        Retrieved inferences may be wrong. Saved facts below are shared across
        your linked channels and included in AI requests.
      </p>
      <button
        className="underline"
        onClick={() =>
          update.mutate({
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          })
        }
      >
        Use this device’s time zone for messages (currently{" "}
        {prefs?.timeZone ?? "UTC"})
      </button>
      <h2 className="text-lg font-semibold">Personal memory</h2>
      {memories.data?.map((m) => (
        <article key={m.id} className="rounded-xl border p-3">
          <p>{m.text}</p>
          <small className="text-muted-foreground">
            {m.kind} · {m.source.split("/")[0]} ·{" "}
            {m.updatedAt.toLocaleDateString()}
          </small>
          <div>
            <button
              onClick={() => {
                setText(m.text);
                setId(m.id);
              }}
            >
              Edit
            </button>{" "}
            · <button onClick={() => remove.mutate(m.id)}>Forget</button>
          </div>
        </article>
      ))}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ id, text, kind: "fact" });
        }}
      >
        <Input
          aria-label="Fact"
          placeholder="Something to remember…"
          value={text}
          required
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
        />
        <Button disabled={save.isPending}>Save</Button>
      </form>
      {(remove.error ?? save.error ?? update.error) && (
        <p role="alert">Could not save changes. Try again.</p>
      )}
    </section>
  );
}
