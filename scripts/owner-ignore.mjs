// Inverted Vercel ignore convention. Even a missing runtime must stay held.
import { releasePolicy } from "./release-policy.mjs";
try {
  if (releasePolicy(process.env).stage === "owner-test")
    process.stdout.write("owner-test");
} catch {
  // No output means skip. Never log an invalid key, URL or environment.
}
