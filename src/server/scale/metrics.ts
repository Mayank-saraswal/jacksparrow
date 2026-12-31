import "server-only";
import { db } from "@/server/db";
import { draining, type Owner } from "./intent";
// Authenticated owner's recent operations only. Use bounded samples, never
// select input, result, provider payload, credentials or model reasoning.
export async function health({ userId, workspace }: Owner) {
  const tenant = workspace ? "org:" + workspace : "user:" + userId;
  const [row] = await db.$queryRaw<{ snapshot: unknown }[]>`
 WITH recent AS (
 SELECT state,phase,attempts,calls,tokens,reason,created_at,lease_until,ended_at,
 extract(epoch FROM started_at-created_at)*1000 lag_ms,
 extract(epoch FROM ended_at-created_at)*1000 total_ms
 FROM assistant_intents WHERE owner_id=${userId} AND workspace IS NOT DISTINCT FROM ${workspace}::text
 AND privacy_valid(owner_id,workspace,created_at) AND created_at>=now()-interval '24 hours' ORDER BY seq DESC LIMIT 1000),
 slots AS (
 SELECT provider,coalesce(outcome,case when deadline<now() then 'expired' else 'running' end) outcome,
 extract(epoch FROM ended_at-started_at)*1000 elapsed
 FROM assistant_slots WHERE owner_id=${userId} AND tenant=${tenant}
 AND privacy_valid(owner_id,${workspace},started_at) AND started_at>=now()-interval '24 hours' ORDER BY started_at DESC LIMIT 1000),
 breakdown AS (
 SELECT provider,outcome,count(*) n,count(elapsed) timed,percentile_disc(array[0.50,0.95,0.99]) WITHIN GROUP (ORDER BY elapsed) AS ms FROM slots GROUP BY provider,outcome),
 reasons AS (SELECT reason,count(*) n FROM recent WHERE reason IS NOT NULL GROUP BY reason)
 SELECT jsonb_build_object('turns',count(*),'completed',count(*) FILTER(WHERE state='completed'),
 'finishedLastMinute',count(*) FILTER(WHERE ended_at>now()-interval '1 minute'),
 'depth',count(*) FILTER(WHERE state='queued'),
 'lost',count(*) FILTER(WHERE state='running' AND lease_until<=now()),
 'review',count(*) FILTER(WHERE state='review'),
 'retries',coalesce(sum(greatest(attempts-1,0)),0),
 'tokensReported',sum(tokens),'tokenSamples',count(tokens),'toolStarts',coalesce(sum(calls),0),
 'lagSamples',count(lag_ms),'queueMs',percentile_disc(array[0.5,0.95,0.99]) WITHIN GROUP(ORDER BY lag_ms),
 'durationSamples',count(total_ms),'totalMs',percentile_disc(array[0.5,0.95,0.99]) WITHIN GROUP(ORDER BY total_ms),
 'providerOperations',(SELECT jsonb_agg(breakdown) FROM breakdown),
 'reasons',(SELECT jsonb_agg(reasons) FROM reasons)) snapshot
 FROM recent HAVING ${workspace}::text IS NULL OR EXISTS (SELECT 1 FROM memberships WHERE user_id=${userId} AND org_id=${workspace})`;
  return row
    ? {
        snapshot: row.snapshot,
        draining: draining(),
        cost: null,
        percentiles: [50, 95, 99],
        hours: 24,
        maxSamples: 1000,
      }
    : undefined;
}
