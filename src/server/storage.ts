import "server-only";

import { createClient } from "@supabase/supabase-js";

import { env } from "@/env";

/**
 * Server-side Supabase Storage for exports (audit CSV, GDPR ZIP/JSON). Uses the
 * service-role key. When storage isn't configured we return null so jobs can
 * degrade gracefully (compute + log, skip the signed URL) instead of failing.
 */
const BUCKET = "exports";
const SIGNED_URL_TTL = 24 * 60 * 60; // 24h

function getServiceClient() {
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false } },
  );
}

/**
 * Uploads an export and returns a 24h signed URL, or null when storage is
 * unconfigured. `path` should be scoped (e.g. `org/{orgId}/audit-{ts}.csv`).
 */
export async function uploadExport(
  path: string,
  body: string | Uint8Array,
  contentType: string,
): Promise<string | null> {
  const client = getServiceClient();
  if (!client) {
    console.warn(`[storage] not configured; skipping upload of ${path}`);
    return null;
  }
  await client.storage
    .createBucket(BUCKET, { public: false })
    .catch(() => undefined); // ignore "already exists"

  const { error } = await client.storage
    .from(BUCKET)
    .upload(path, body, { contentType, upsert: true });
  if (error) {
    console.error("[storage] upload failed:", error.message);
    return null;
  }
  const { data } = await client.storage
    .from(BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL);
  return data?.signedUrl ?? null;
}

// Privacy exports never mint bearer URLs. Fail closed on a missing or public
// bucket, and keep all reads behind the authenticated application endpoint.
async function privateBucket() {
  const client = getServiceClient();
  if (!client) throw Error("Private storage unavailable");
  const { data, error } = await client.storage.getBucket(BUCKET);
  if (error || data?.public !== false)
    throw Error("Private storage unavailable");
  return client.storage.from(BUCKET);
}
export async function storePart(path: string, body: string) {
  const { error } = await (
    await privateBucket()
  ).upload(path, body, {
    contentType: "application/json",
    upsert: true,
    cacheControl: "0",
  });
  if (error) throw Error("Export write failed");
}
export async function getPart(path: string) {
  const { data, error } = await (await privateBucket()).download(path);
  if (error || !data || data.size > 1048576) throw Error("Export read failed");
  return data.text();
}
export async function purgeLegacyExports(userId: string) {
  if (!/^[a-zA-Z0-9_-]{1,150}$/.test(userId))
    throw Error("Invalid account path");
  await removeParts("user/" + userId, /^export-\d+\.json$/);
}
export async function purgeParts(folder: string) {
  await removeParts(folder, /^\d+-[a-f0-9]{64}\.json$/);
}
async function removeParts(folder: string, filename: RegExp) {
  const store = await privateBucket();
  // A dedicated opaque prefix, never a user-supplied path. Verify after removal.
  const list = async () => {
    const { data, error } = await store.list(folder, { limit: 513 });
    if (error || !data || data.some((x) => !filename.test(x.name)))
      throw Error("Export inventory unavailable");
    return data.map((x) => folder + "/" + x.name);
  };
  const objects = await list();
  for (let i = 0; i < objects.length; i += 100) {
    const { error } = await store.remove(objects.slice(i, i + 100));
    if (error) throw Error("Export cleanup incomplete");
  }
  if ((await list()).length) throw Error("Export cleanup incomplete");
}
