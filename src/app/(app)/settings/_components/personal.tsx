"use client";
import { MemoryPane } from "./memory-pane";
import { api } from "@/trpc/react";
export function Personal() {
  const list = api.assistant.list.useQuery(),
    scope = api.assistant.memoryScope.useQuery(),
    memories = api.assistant.memories.useQuery();
  const links = api.channels.links.useQuery();
  const prefs = list.data?.prefs;
  const update = api.assistant.preferences.useMutation({
    onSuccess: async () => {
      await list.refetch();
    },
  });
  const save = api.assistant.remember.useMutation({
    onSettled: () => void memories.refetch(),
  });
  const remove = api.assistant.forget.useMutation({
    onSettled: () => void memories.refetch(),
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
        After linking a private chat below, refresh this page and select it to
        receive reminder text and alerts for new reports or monitor changes.
        Message charges may apply.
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
        Retrieved inferences may be wrong. Only personal web and app queries use
        Mem0. Relevant saved notes can appear in AI requests.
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
      {memories.error || scope.error ? (
        <p role="alert">
          Couldn’t load your memories.{" "}
          <button
            onClick={() => {
              void memories.refetch();
              void scope.refetch();
            }}
          >
            Retry
          </button>
        </p>
      ) : !memories.data || !scope.data ? (
        <p role="status">Loading your memories…</p>
      ) : (
        <MemoryPane
          key={String(scope.data.workspace)}
          rows={memories.data}
          workspace={scope.data.workspace}
          pending={save.isPending || remove.isPending}
          save={(draft, done) => save.mutate(draft, { onSuccess: done })}
          forget={(input, done) =>
            remove.mutate(input, {
              onSuccess: (result) => {
                if (result.count) done();
              },
            })
          }
        />
      )}
      {remove.data?.count === 0 && (
        <p role="alert">That note changed. Check the latest version.</p>
      )}
      {(remove.error ?? save.error ?? update.error) && (
        <p role="alert">
          Couldn’t save. Refresh and use a short fact without secrets or
          permissions.
        </p>
      )}
    </section>
  );
}
