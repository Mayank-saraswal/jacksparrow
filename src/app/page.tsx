import { auth } from "@clerk/nextjs/server";
import { Landing } from "./_components/landing";
import "./landing.css";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.HEDWIGS_PUBLIC_ONLY === "1")
    return <Landing signedIn={false} planner maintenance />;
  const { userId } = await auth();
  return (
    <Landing
      signedIn={Boolean(userId)}
      planner={(await searchParams).planner === "1"}
    />
  );
}
