-- Operator only. A stale hold may represent a real charge. Never time it out.
SELECT m.period, m.stopped, m.inflight IS NOT NULL AS busy_or_uncertain,
 count(a.id) FILTER(WHERE a.charged=0) AS declined, m.ceiling/1e9 AS cap_usd, m.committed/1e9 AS receipted_usd,
 m.held/1e9 AS unresolved_max_usd,(m.ceiling-m.committed-m.held)/1e9 AS local_headroom_usd,
 count(a.id) AS attempts,count(a.id) FILTER(WHERE a.settled IS NULL) AS held_attempts,
 min(a.opened) FILTER(WHERE a.settled IS NULL) AS oldest_unresolved,
 sum(a.input_tokens) AS known_input, sum(a.output_tokens) AS known_output,
 m.held=coalesce(sum(a.reserved) FILTER(WHERE a.settled IS NULL),0)
 AND m.committed=coalesce(sum(a.charged),0) AS consistent
FROM gateway_month m LEFT JOIN gateway_attempt a USING(period)
GROUP BY m.period ORDER BY m.period DESC LIMIT 13;
