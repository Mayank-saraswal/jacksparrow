import { redirect } from "next/navigation";
import { auth, currentUser } from "@clerk/nextjs/server";

import { BotDesk } from "./_components/bot-desk";
import { DashboardChat } from "./_components/dashboard-chat";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ room?: string; result?: string }>;
}) {
  const { userId, orgId } = await auth();
  if (!userId) redirect("/sign-in");

  const { room, result } = await searchParams;
  if (typeof room === "string" && room)
    return (
      <BotDesk
        selected={room}
        result={typeof result === "string" ? result : undefined}
        key={JSON.stringify([userId, orgId, room, result])}
      />
    );
  const user = await currentUser();
  const firstName =
    user?.firstName ??
    user?.username ??
    user?.emailAddresses[0]?.emailAddress.split("@")[0] ??
    "there";

  return (
    <>
      {/* Assistant — reuses the existing /api/chat agent path */}
      <div className="flex min-h-0 flex-1 flex-col">
        <DashboardChat key="new-chat" firstName={firstName} />
      </div>
    </>
  );
}
