/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
import "./src/env.js";

// Release interlock. A reviewed release change must lift the hold. Old
// production/planner flags alone must never publish this branch or main.
const ref = process.env.VERCEL_GIT_COMMIT_REF?.replace(/^refs\/heads\//, "");
if (
  process.env.VERCEL_ENV === "production" ||
  ref === "main" ||
  ref === "hedwigs-review-9b038ba-c41e" ||
  ((process.env.VERCEL === "1" || process.env.VERCEL_ENV) && !ref)
) {
  throw new Error("Hedwigs release hold. See docs/release-gate.md.");
}

/** @type {import("next").NextConfig} */
const config = {
  // Freeze this public boolean into both middleware and server components.
  env: {
    HEDWIGS_PUBLIC_ONLY: process.env.HEDWIGS_PUBLIC_ONLY === "1" ? "1" : "0",
  },
  // Pin the file-tracing root to this project. Without this, Next walks UP the
  // directory tree looking for a lockfile and can land on the Windows user
  // profile (C:\Users\<you>), then crashes scanning the protected
  // "Application Data" junction with EPERM. It also stops the nested
  // referance-landingpage/ lockfile from being mistaken for the workspace root.
  outputFileTracingRoot: import.meta.dirname,
  output: "standalone",
  // Keep build-time file tracing from descending into the design-reference app.
  outputFileTracingExcludes: {
    "*": ["./referance-landingpage/**", "C:/Users/**", "C:\\Users\\**"],
  },
  experimental: {
    // Loading every route delayed even the first health probe on 15.5.
    preloadEntriesOnStart: false,
    serverActions: {
      allowedOrigins: [
        "jacksparrow.mayanksaraswal.in",
        "www.hedwigs.site",
        "hedwigs.site",
      ],
    },
  },
};

export default config;
