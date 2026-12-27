import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { SectionLabel } from "@/components/ui/section-label";
import { IntegrationsList } from "./_components/integrations-list";
import { OrgIntegrations } from "./_components/org-integrations";
import { ScoreInboxButton } from "./_components/score-inbox-button";

const ERROR_MESSAGES: Record<string, string> = {
  oauth_failed:
    "Something went wrong connecting your account. Please try again.",
  invalid_state:
    "The connection request expired or was tampered with. Please try again.",
  missing_code_or_state:
    "The provider did not return a valid response. Please try again.",
  access_denied: "You declined the permission request.",
};

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { userId, orgId } = await auth();
  if (!userId) redirect("/sign-in");

  const params = await searchParams;
  const connected =
    typeof params.connected === "string" ? params.connected : undefined;
  const errorKey = typeof params.error === "string" ? params.error : undefined;
  const errorMessage = errorKey
    ? (ERROR_MESSAGES[errorKey] ??
      `Connection failed (${errorKey}). Please try again.`)
    : undefined;

  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12 sm:py-16">
      <header className="mb-8">
        <SectionLabel index={1} total={2}>
          Connections
        </SectionLabel>
        <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
          Connectors
        </h1>
        <p className="text-muted-foreground mt-2 max-w-md text-sm">
          Choose which accounts Hedwigs can use. Gmail, Outlook mail and Google
          Calendar sync in the background. Microsoft readers and personal API keys are used
          when you ask.
        </p>
      </header>

      {connected && (
        <div className="mb-5 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400">
          Account connected. Check its status below.
        </div>
      )}
      {errorMessage && (
        <div className="border-destructive/30 bg-destructive/10 text-destructive mb-5 rounded-lg border px-3 py-2 text-xs">
          {errorMessage}
        </div>
      )}

      <IntegrationsList />
      {orgId && (
        <details className="my-5">
          <summary>Workspace connectors and sync</summary>
          <OrgIntegrations />
          <ScoreInboxButton />
        </details>
      )}
    </main>
  );
}
