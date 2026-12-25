import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { redirect } from "next/navigation";

import { SectionLabel } from "@/components/ui/section-label";
import { ScheduledList } from "./_components/scheduled-list";

export default async function ScheduledPage({
  searchParams,
}: {
  searchParams: Promise<{ review?: string }>;
}) {
  const reviewOnly = (await searchParams).review === "1";
  const { userId } = await auth();
  if (!userId) redirect("/");

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <header className="mb-6">
        <SectionLabel>Outbox</SectionLabel>
        <h1 className="mt-3 text-2xl font-bold tracking-tight">
          {reviewOnly ? "Unconfirmed scheduled mail" : "Scheduled & sending"}
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          {reviewOnly
            ? "Check Gmail Sent before sending again. Marking an email reviewed only updates your list."
            : "Messages waiting to send, plus anything that failed."}
        </p>
        <Link
          className="inline-block py-2 text-sm underline underline-offset-4"
          href={reviewOnly ? "/scheduled" : "/scheduled?review=1"}
        >
          {reviewOnly ? "View all scheduled mail" : "Review unconfirmed mail"}
        </Link>
      </header>
      <ScheduledList reviewOnly={reviewOnly} />
    </main>
  );
}
