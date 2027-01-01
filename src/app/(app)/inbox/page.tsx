import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { SourceThread } from "./_components/source-thread";
import { mailDestination } from "@/lib/mail-destination";

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<{ thread?: string | string[] }>;
}) {
  const { userId, orgId } = await auth();
  if (!userId) redirect("/sign-in");
  const target = mailDestination((await searchParams).thread, Boolean(orgId));
  if ("redirect" in target) redirect(target.redirect);
  return <SourceThread id={target.id} />;
}
