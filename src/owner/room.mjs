import pg from "pg";
import { requireCheck } from "./policy.mjs";
import { next } from "./chat.mjs";
import { verifyDatabase } from "./database.mjs";
// Namespace is unreachable through ordinary Clerk user IDs. Registration is
// operator-only. No first visitor creates a row or selects an account.
export async function transact(ctx, user, request, signal) {
  const db = new pg.Client(ctx.db);
  let failed = false;
  db.on("error", () => {
    failed = true;
  });
  const live = () =>
    requireCheck(
      !failed &&
        !signal.aborted &&
        user.owner === ctx.p.owner &&
        Date.now() < user.deadline &&
        Date.now() < Date.parse(ctx.p.expires),
    );
  live();
  const uid = "owner-test:" + user.owner,
    room = "test-chat:" + user.owner;
  try {
    await db.connect();
    await db.query("BEGIN");
    await db.query(
      "SET LOCAL statement_timeout='1500ms'; SET LOCAL lock_timeout='400ms'; SET LOCAL search_path=pg_catalog,public,pg_temp",
    );
    await verifyDatabase(db);
    const r = await db.query(
      `SELECT c.summary FROM public.chat_conversations c JOIN public.users u ON u.id=c.user_id
     WHERE c.id=$1 AND c.user_id=$2 AND c.workspace IS NULL AND u.deletion_scheduled_at IS NULL
     AND c.title='Owner test' FOR UPDATE NOWAIT`,
      [room, uid],
    );
    requireCheck(
      r.rowCount === 1 && /^turns:(0|[1-9]\d?|100)$/.test(r.rows[0].summary),
    );
    const seq = Number(r.rows[0].summary.slice(6));
    const messages = await db.query(
      `SELECT id,role,content FROM public.chat_messages WHERE conversation_id=$1 ORDER BY id COLLATE "C" LIMIT 97`,
      [room],
    );
    requireCheck(messages.rowCount <= 96 && messages.rowCount % 3 === 0);
    const turns = [];
    for (let i = 0; i < messages.rowCount; i += 3) {
      const [a, b, m] = messages.rows.slice(i, i + 3);
      const base =
        room +
        ":" +
        String(seq - messages.rowCount / 3 + i / 3 + 1).padStart(3, "0");
      requireCheck(
        a.id === base + "a" &&
          b.id === base + "b" &&
          m.id === base + "c" &&
          a.role === "user" &&
          b.role === "assistant" &&
          m.role === "data",
      );
      turns.push({
        ...JSON.parse(m.content),
        text: a.content,
        answer: b.content,
      });
    }
    live();
    const result = next({ seq, turns }, request);
    if (result.write) {
      if (!result.write.length)
        await db.query(
          "DELETE FROM public.chat_messages WHERE conversation_id=$1",
          [room],
        );
      else {
        const { text, answer, ...meta } = result.write.at(-1);
        const base = room + ":" + String(seq + 1).padStart(3, "0");
        await db.query(
          `INSERT INTO public.chat_messages (id,conversation_id,role,content)
          VALUES ($1,$2,'user',$3),($4,$2,'assistant',$5),($6,$2,'data',$7)`,
          [
            base + "a",
            room,
            text,
            base + "b",
            answer,
            base + "c",
            JSON.stringify(meta),
          ],
        );
      }
      const updated = await db.query(
        `UPDATE public.chat_conversations SET summary=$3, updated_at=clock_timestamp()
       WHERE id=$1 AND user_id=$2 AND summary IS NOT DISTINCT FROM $4::text AND clock_timestamp()<to_timestamp($5::double precision / 1000)`,
        [
          room,
          uid,
          "turns:" + (seq + 1),
          !result.write.length && turns.length ? null : "turns:" + seq,
          Math.min(user.deadline, Date.parse(ctx.p.expires)),
        ],
      );
      requireCheck(updated.rowCount === 1);
    }
    live();
    await db.query("COMMIT");
    live();
    return result.output;
  } finally {
    await db.end().catch(() => {});
  }
}
