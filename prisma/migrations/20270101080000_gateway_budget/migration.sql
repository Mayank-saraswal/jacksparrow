-- Currency unit is one billionth of one USD. Deliberately no actor or content.
CREATE TABLE gateway_month (
  period date PRIMARY KEY CHECK (extract(day FROM period)=1),
  contract char(64) NOT NULL CHECK(contract ~ '^[0-9a-f]{64}$'),
  ceiling bigint NOT NULL CHECK(ceiling BETWEEN 1 AND 30000000000),
  committed bigint NOT NULL DEFAULT 0 CHECK(committed>=0),
  held bigint NOT NULL DEFAULT 0 CHECK(held>=0),
  inflight uuid,
  stopped boolean NOT NULL DEFAULT false,
  CHECK (committed + held <= ceiling)
);
CREATE TABLE gateway_attempt (
  id uuid PRIMARY KEY,
  period date NOT NULL REFERENCES gateway_month(period) ON DELETE RESTRICT,
  kind text NOT NULL CHECK(kind IN ('chat','stream','embedding')),
  reserved bigint NOT NULL CHECK(reserved BETWEEN 1 AND 30000000000),
  opened timestamptz NOT NULL DEFAULT clock_timestamp(),
  dispatched timestamptz,
  settled timestamptz,
  input_tokens integer CHECK(input_tokens>=0),
  output_tokens integer CHECK(output_tokens>=0),
  charged bigint CHECK(charged BETWEEN 0 AND reserved),
  CHECK (charged IS NULL OR ((charged=0)=(dispatched IS NULL))),
  CHECK ((settled IS NULL AND charged IS NULL AND input_tokens IS NULL AND output_tokens IS NULL)
    OR (settled IS NOT NULL AND charged IS NOT NULL AND input_tokens IS NOT NULL AND output_tokens IS NOT NULL))
);
CREATE INDEX gateway_unsettled ON gateway_attempt(period,opened) WHERE settled IS NULL;
REVOKE ALL ON gateway_month, gateway_attempt FROM PUBLIC;
