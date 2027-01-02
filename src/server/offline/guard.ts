import "server-only";

// These contracts have no public routes, production migrations or live adapters.
// Never connect on a feature flag, a remote DB or an inherited preview target.
export function offlineOnly() {
  const url = process.env.TEST_DATABASE_URL;
  if (
    process.env.NODE_ENV !== "test" ||
    process.env.VERCEL ||
    process.env.RAILWAY_ENVIRONMENT ||
    !url ||
    !/^postgresql:\/\/postgres@127\.0\.0\.1:[1-9]\d{0,4}\/hedwigs_test\w+$/.test(
      url,
    ) ||
    process.env.DATABASE_URL !== url ||
    process.env.DIRECT_URL !== url
  )
    throw Error("Offline fixture unavailable");
}
