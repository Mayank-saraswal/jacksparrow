import { auth } from "@clerk/nextjs/server";
import { Landing } from "./_components/landing";
import "./landing.css";

export default async function Home() {
  const { userId } = await auth();
  return <Landing signedIn={Boolean(userId)} />;
}
