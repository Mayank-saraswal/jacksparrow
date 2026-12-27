"use client";

import { useState, type FormEvent } from "react";
import {
  BellRinging,
  Cloud,
  Database,
  FilmSlate,
  Lightning,
  Notebook,
  Package,
  Pulse,
} from "@phosphor-icons/react";
import { api } from "@/trpc/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CloudPlugin } from "@/lib/cloud-request";

export const cloudMeta = {
  supabase: {
    name: "Supabase",
    Icon: Lightning,
    color: "text-emerald-600",
    description:
      "List project names and regions without querying your databases.",
    example: "Show my Supabase projects",
    access:
      "Use a fine-grained personal token with Projects Read only. Never enter a database password or service key.",
  },
  neon: {
    name: "Neon",
    Icon: Database,
    color: "text-teal-600",
    description: "List project names and regions in one organization.",
    example: "Mere Neon projects dikhao",
    access:
      "Use a dedicated viewer’s personal API key. It can access other organizations that viewer belongs to. Organization keys have admin access.",
  },
  cloudflare: {
    name: "Cloudflare",
    Icon: Cloud,
    color: "text-orange-600",
    description: "Check your zones and their activation status.",
    example: "Show my Cloudflare zones",
    access:
      "Use a token with Zone Read only for the zones you want to share. Avoid global API keys.",
  },
  higgsfield: {
    name: "Higgsfield",
    Icon: FilmSlate,
    color: "text-neutral-800",
    description:
      "Check an existing generation by request ID. No new generations.",
    example: "Check Higgsfield status <request ID>",
    access:
      "Use a dedicated key in key_id:secret format. The key can authorize paid jobs elsewhere. Hedwigs only reads status.",
  },
  sentry: {
    name: "Sentry",
    Icon: Pulse,
    color: "text-violet-700",
    description: "List organizations visible to your Sentry account.",
    example: "Show my Sentry organizations",
    access: "Use an auth token with org:read only.",
  },
  pagerduty: {
    name: "PagerDuty",
    Icon: BellRinging,
    color: "text-green-700",
    description: "See recent incident numbers and statuses.",
    example: "Show my PagerDuty incidents",
    access:
      "Use a read-only REST API key. Incident details and logs stay out of chat.",
  },
  stripe: {
    name: "Stripe",
    Icon: Package,
    color: "text-indigo-600",
    description:
      "List active products without reading payment or customer data.",
    example: "Show my active Stripe products",
    access:
      "Use a restricted key starting with rk_test_ or rk_live_ with Products Read only.",
  },
  granola: {
    name: "Granola",
    Icon: Notebook,
    color: "text-lime-700",
    description:
      "See up to five recent titles of notes Granola has summarized.",
    example: "Show my Granola notes",
    access:
      "Use a personal API key with Personal notes only. This includes notes shared with you. Leave deletion off. Hedwigs can’t verify the key’s scope.",
  },
} as const;

export function CloudConnection({
  plugin,
  saved,
}: {
  plugin: CloudPlugin;
  saved: boolean;
}) {
  const { name, access } = cloudMeta[plugin];
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const utils = api.useUtils();
  const action = saved ? "Manage" : "Connect";

  async function change(form?: HTMLFormElement) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/integrations/${plugin}/key`, {
        method: form ? "POST" : "DELETE",
        ...(form && {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(Object.fromEntries(new FormData(form))),
        }),
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 400) {
        setError("Check the key format and try again.");
        return;
      }
      if (response.status !== 204) throw Error();
      await utils.integrations.status.invalidate();
      setOpen(false);
    } catch {
      setError(
        "Couldn’t confirm this change. Refresh to check your connection.",
      );
    } finally {
      form?.reset();
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void change(event.currentTarget);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (pending) return;
        setError("");
        setOpen(value);
      }}
    >
      <DialogTrigger asChild>
        <Button
          aria-label={action + " " + name}
          variant="secondary"
          className="h-10 rounded-md text-sm"
        >
          {action}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto">
        <DialogTitle>
          {action} {name}
        </DialogTitle>
        <DialogDescription>{access}</DialogDescription>
        <form
          onSubmit={submit}
          method="post"
          className="grid min-w-0 gap-4 text-sm"
        >
          {plugin === "neon" && (
            <label className="grid gap-1">
              Organization ID
              <Input
                name="orgId"
                required
                maxLength={128}
                autoComplete="off"
                className="h-11 text-base"
              />
            </label>
          )}
          <label className="grid gap-1">
            {saved ? "Replacement API key" : "API key or token"}
            <Input
              name="token"
              required
              type="password"
              autoComplete="new-password"
              maxLength={4096}
              className="h-11 text-base"
            />
          </label>
          <p className="text-muted-foreground text-xs">
            Encrypted in self-hosted Corsair. Only personal chat can read
            results. Never paste a key into chat.
          </p>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={pending}
              type="submit"
              className="h-11 rounded-md"
            >
              {pending ? "Updating…" : saved ? "Replace key" : "Save key"}
            </Button>
            {saved && (
              <Button
                disabled={pending}
                type="button"
                variant="destructive"
                className="h-11 rounded-md"
                onClick={() => void change()}
              >
                Disconnect
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
