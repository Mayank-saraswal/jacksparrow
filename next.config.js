/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
import "./src/env.js";

import { releasePolicy } from "./scripts/release-policy.mjs";
import { approvedGateway } from "./scripts/approved-gateway.mjs";
const release = releasePolicy(process.env);
if (
  release.stage === "active" &&
  !approvedGateway(process.env.HEDWIGS_GATEWAY_CONTRACT)
) {
  throw new Error(
    "Hedwigs release hold. Production gateway contract unverified.",
  );
}

/** @type {import("next").NextConfig} */
const config = {
  // Mutually exclusive entrypoints. The owner build has no app router,
  // middleware, server actions, provider endpoints or worker manifests.
  pageExtensions: release.stage === "owner-test" ? ["jsx"] : ["ts", "tsx"],
  ...(release.stage === "owner-test"
    ? {
        images: { unoptimized: true },
        poweredByHeader: false,
      }
    : {}),
  // Freeze only public release metadata into both middleware and server components.
  env: {
    // Freeze the held lanes in hosted bundles, even on runtime env drift.
    ...(release.stage !== "local" ||
    process.env.VERCEL ||
    process.env.VERCEL_ENV
      ? {
          HEDWIGS_CONTEXT_MODE: "off",
          HEDWIGS_SIGNED_EVENTS: "0",
          HEDWIGS_GMAIL_RECONCILE: "0",
        }
      : {}),
    HEDWIGS_BUILD_STAGE: release.stage,
    HEDWIGS_OWNER_SEAL: release.seal ?? "",
    HEDWIGS_BUILD_SHA: release.revision,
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
