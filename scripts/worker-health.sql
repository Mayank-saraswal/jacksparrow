-- Run with a short statement timeout, read only, separate from /api/health.
-- A fresh sweep is evidence the clock ran. Queue and exception rows measure
-- different conditions and must alert independently. No owner or job details.
WITH lanes(id,limit_seconds) AS (VALUES
 ('turn',180),('deadline',180),('receipt',180),('background',180),
 ('delivery',180),('mail',180),('verification',180),('memory',180),
 ('exports',180),('sync',180),('maintenance',180),('replies',720)),
due(id,at) AS (
 VALUES
 ('queued-turn',(SELECT min(available_at) FROM assistant_intents WHERE state='queued')),
 ('lost-turn',(SELECT min(lease_until) FROM assistant_intents WHERE state='running')),
 ('queued-task',(SELECT min("wakeAt") FROM assistant_tasks WHERE NOT paused AND state IN ('queued','waiting_for_event'))),
 ('lost-task',(SELECT min("leaseUntil") FROM assistant_tasks WHERE NOT paused AND state IN ('running','verifying'))),
 ('connector-signals',(SELECT min(due_at) FROM assistant_sync_outbox WHERE state='signal')),
 ('sync-delivery',(SELECT min(due_at) FROM assistant_sync_outbox WHERE state='queued'))),
alerts(id,present) AS (
 VALUES
 ('dispatch-limit', EXISTS(SELECT FROM assistant_intents WHERE reason='dispatch_limit')
   OR EXISTS(SELECT FROM assistant_tasks WHERE (paused OR state='failed') AND wake_count>=4)),
 ('unresolved-turn', EXISTS(SELECT FROM assistant_intents WHERE state='review')),
 ('dead-sync', EXISTS(SELECT FROM assistant_sync_outbox WHERE state='dead' OR repair_reason='review')))
SELECT l.id,CASE WHEN s.id IS NULL THEN 'missing'
 WHEN s.scheduled_at>now()+interval '30 seconds' THEN 'clock_skew'
 WHEN least(s.scheduled_at,s.finished_at)<now()-make_interval(secs=>limit_seconds) THEN 'silent'
 ELSE s.outcome END status,
 floor(extract(epoch FROM now()-s.scheduled_at))::bigint age_seconds,
 s.finished_at,s.last_success_at,s.offered,s.fallback,s.failed
FROM lanes l LEFT JOIN assistant_sweeps s ON l.id=s.id
UNION ALL
SELECT id,CASE WHEN at<now()-interval '3 minutes' THEN 'overdue' ELSE 'ok' END,
 greatest(0,floor(extract(epoch FROM now()-at))::bigint),null,null,null,null,null
FROM due
UNION ALL
SELECT id,CASE WHEN present THEN 'review' ELSE 'ok' END,null,null,null,null,null,null FROM alerts
ORDER BY 1;
