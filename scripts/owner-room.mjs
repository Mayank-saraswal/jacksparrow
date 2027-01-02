// Offline operator entry only. Never invoked by a server or during build.
import pg from "pg";
import {
  freshTarget,
  productionPair,
  checkCheckout,
  checkManifest,
} from "./fresh-target.mjs";
import { verifyDatabase } from "../src/owner/database.mjs";
import { requireCheck } from "../src/owner/policy.mjs";
async function manage() {
  const env = process.env;
  const intent = process.argv[2];
  const owner = env.HEDWIGS_TEST_OWNER_SHA256;
  requireCheck(
    ["enroll", "hold"].includes(intent) &&
      env.HEDWIGS_BOOTSTRAP_BRANCH === "br-blue-forest-bscnn9u7" &&
      /^[a-f0-9]{64}$/.test(owner) &&
      !/^0+$/.test(owner) &&
      !env.VERCEL &&
      !env.CI &&
      !env.RAILWAY_ENVIRONMENT_NAME,
  );
  const hosted = freshTarget(env) === "hosted";
  if (hosted) checkCheckout(env.HEDWIGS_BOOTSTRAP_SHA);
  checkManifest();
  const db = new pg.Client(
    hosted
      ? productionPair(env)[0]
      : { connectionString: env.DIRECT_URL, connectionTimeoutMillis: 3000 },
  );
  const uid = "owner-test:" + owner,
    room = "test-chat:" + owner;
  try {
    await db.connect();
    await db.query("BEGIN");
    await db.query(
      "SET LOCAL search_path=pg_catalog,public,pg_temp; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='5s'",
    );
    await verifyDatabase(db);
    if (intent === "enroll") {
      await db.query(
        "INSERT INTO public.users (id,updated_at) VALUES ($1,clock_timestamp())",
        [uid],
      );
      await db.query(
        "INSERT INTO public.chat_conversations (id,user_id,title,summary,updated_at) VALUES ($1,$2,'Owner test','turns:0',clock_timestamp())",
        [room, uid],
      );
    } else {
      const r = await db.query(
        "UPDATE public.chat_conversations SET title='Owner test held',updated_at=clock_timestamp() WHERE id=$1 AND user_id=$2 AND workspace IS NULL",
        [room, uid],
      );
      requireCheck(r.rowCount === 1);
    }
    await db.query("COMMIT");
    console.log(
      intent === "enroll" ? "Private room enrolled" : "Private room held",
    );
  } finally {
    await db.end().catch(() => {});
  }
}
try {
  await manage();
} catch {
  console.error(
    "Owner operation refused or unconfirmed. Verify the target and state before continuing.",
  );
  process.exitCode = 1;
}
