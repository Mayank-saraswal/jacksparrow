import type { SetupCredentials } from "corsair/setup";
import {
  developerReaders,
  vercelSlug,
} from "../src/server/plugins/developer-read";

// Validate every supplied reader before opening a database connection.
export function developerSetup(
  env: Record<string, string | undefined>,
  developersOnly: boolean,
) {
  const pairs = {
    github: [env.GITHUB_READER_CLIENT_ID, env.GITHUB_READER_CLIENT_SECRET],
    railway: [env.RAILWAY_READER_CLIENT_ID, env.RAILWAY_READER_CLIENT_SECRET],
    vercel: [env.VERCEL_READER_CLIENT_ID, env.VERCEL_READER_CLIENT_SECRET],
  } as const;
  const credentials: SetupCredentials = {};
  const plugins = developerReaders().filter(({ id }) => {
    const [client, secret] = pairs[id];
    const slug = id === "vercel" ? env.VERCEL_READER_SLUG : undefined;
    // Unused entries in .env.example are empty strings.
    if (!client && !secret && !slug) return !developersOnly;
    if (
      !client?.trim() ||
      !secret?.trim() ||
      (id === "vercel" && !vercelSlug(slug ?? ""))
    ) {
      if (developersOnly) throw Error("Incomplete reader configuration: " + id);
      return true;
    }
    credentials[id] = { client_id: client, client_secret: secret };
    return true;
  });
  if (!plugins.length) throw Error("Configure at least one developer reader");
  return { plugins, credentials };
}
