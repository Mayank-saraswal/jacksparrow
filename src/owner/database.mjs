import { requireCheck, hash } from "./policy.mjs";
export const migrationHash =
  "7eb88a6be841e630082f42a7aec86dcfa263cacfc7fb59fffcfbd1371d97f031";
export async function verifyDatabase(c) {
  const rows =
    await c.query(`SELECT migration_name, checksum FROM public._prisma_migrations
   WHERE current_database()='hedwigs' AND current_setting('server_version_num')::int/10000=17
   AND finished_at is not null and rolled_back_at is null
   AND (SELECT count(*) FROM public._prisma_migrations)=49 ORDER BY migration_name COLLATE "C" LIMIT 50`);
  requireCheck(
    rows.rowCount === 49 &&
      hash(
        rows.rows.map((r) => r.migration_name + ":" + r.checksum).join("\n"),
      ) === migrationHash,
  );
}
