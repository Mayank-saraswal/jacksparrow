-- Fixed cardinality. Operational state only, no request IDs, users or secrets.
CREATE TABLE assistant_sweeps (
  id text PRIMARY KEY CHECK(id IN ('turn','deadline','receipt','background','delivery','mail','verification','memory','exports','sync','maintenance','replies')),
  scheduled_at timestamptz NOT NULL,
  finished_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_success_at timestamptz,
  outcome text NOT NULL CHECK(outcome IN ('ok','degraded','draining')),
  offered integer NOT NULL DEFAULT 0 CHECK(offered >= 0),
  fallback integer NOT NULL DEFAULT 0 CHECK(fallback BETWEEN 0 AND offered),
  failed integer NOT NULL DEFAULT 0 CHECK(failed BETWEEN 0 AND offered)
);
