import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { currentTurn, hash, type Fence } from "./intent";

// Only an empty list, never event details, is reusable. This is a short
// observation for one exact model turn, not a booking availability check.
// The policy gate still checks budget, timeout and the account on every call.
const range = z.strictObject({
  timeMin: z.string().max(60),
  timeMax: z.string().max(60),
});
export async function calendarStep(
  f: Fence,
  owner: string,
  account: string,
  input: unknown,
  read: () => Promise<unknown>,
) {
  const window = range.safeParse(input).data;
  if (!window) return read();
  const key = hash(
    "listEvents/v1",
    f.id,
    owner,
    account,
    window.timeMin,
    window.timeMax,
  );
  if (f.resume) {
    const [saved] = await db.$queryRaw<{ hit: boolean }[]>`SELECT
      progress->>'emptyCalendar'=${key} AND
      (progress->>'observed')::timestamptz BETWEEN clock_timestamp()-interval '90 seconds' AND clock_timestamp() AS hit
      FROM assistant_intents WHERE ${currentTurn(f, 0)} AND phase='generation'
      AND channel='web' AND owner_id=${owner} AND workspace IS NULL`;
    if (saved?.hit) return [];
  }
  const result = await read();
  if (Array.isArray(result) && result.length === 0)
    await db.$executeRaw`UPDATE assistant_intents SET progress=jsonb_build_object(
      'emptyCalendar',${key}::text,'observed',clock_timestamp())
      WHERE ${currentTurn(f, 0)} AND phase='generation' AND channel='web' AND owner_id=${owner} AND workspace IS NULL`;
  return result;
}
