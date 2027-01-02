import "server-only";
import { createHash } from "node:crypto";
import type { PushTrust } from "./pubsub";

// Deliberately no hosted config, HTTP reader, provider watch or key loader.
// The application must not infer consent from an existing Gmail connection.
export type GmailFixture = {
  trust: PushTrust & { topic: string };
  read(input: {
    accountId: string;
    path: string;
    params: URLSearchParams;
    signal: AbortSignal;
  }): Promise<Response>;
};
let active: GmailFixture | undefined;
const offline = () =>
  process.env.NODE_ENV === "test" &&
  !process.env.VERCEL &&
  !process.env.RAILWAY_ENVIRONMENT &&
  process.env.HEDWIGS_SIGNED_EVENTS === "1";

export function installGmailFixture(fixture: GmailFixture) {
  const { topic, subscription } = fixture.trust;
  if (
    !offline() ||
    active ||
    !/^projects\/[a-z0-9][a-z0-9-]{0,62}\/topics\/[a-zA-Z][a-zA-Z0-9._~-]{2,254}$/.test(
      topic,
    ) ||
    topic.split("/")[1] !== subscription.split("/")[1]
  )
    throw Error("Offline watch unavailable");
  const pinned = Object.freeze({
    ...fixture,
    trust: Object.freeze({
      ...fixture.trust,
      keys: Object.freeze({ ...fixture.trust.keys }),
    }),
  });
  active = pinned;
  return () => {
    if (active === pinned) active = undefined;
  };
}
export const gmailFixture = () => (offline() ? active : undefined);
export const mailPolicy = ({ trust: t }: GmailFixture) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        "gmail.history/v1",
        t.topic,
        t.subscription,
        t.endpoint,
        t.audience,
        t.subject,
        t.email,
      ]),
    )
    .digest("hex");
