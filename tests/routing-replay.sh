#!/usr/bin/env bash
# Run from the repository root. Requires a throwaway loopback PostgreSQL
# instance with pgvector and a previously generated local Prisma client.
# Leaves three fresh databases and a unique local artifact directory for review.
set -euo pipefail
base=d226802f70a820982dcea5f2a6f99e0351ab2daa
port=${1:?Supply the port of the disposable PG instance}
[[ $port =~ ^[1-9][0-9]{3,4}$ && $port -le 65535 ]]
test -x node_modules/.bin/vitest
root=$(pwd)
out=$(mktemp -d "${TMPDIR:-/tmp}/hedwigs-routing-XXXXXXXX")
printf 'Results in %s\n' "$out"
prev="$out/previous"
mkdir "$prev"
git archive "$base" src tests scripts/test-database.mjs prisma mobile/src mobile/package.json mobile/tsconfig.json package.json tsconfig.json vitest.integration.ts | tar -x -C "$prev"
for path in node_modules mobile/node_modules generated; do
  ln -s "$root/$path" "$prev/$path"
done
# The only additions to the archived baseline are the evaluator and its data.
cp tests/routing-{grade,holdout,transfer}.ts "$prev/tests/"
for suite in assistant calendar-recovery; do
  f=tests/$suite.integration.ts
  sed -n '/^\/\/ M8 held-out replay/,$p' "$f" >> "$prev/$f"
done
prefix=hedwigs_testm8$(date +%s)$$
measure() (
  cd "$1"
  export M8_EVAL="$2" TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:$port/${prefix}$2"
  echo "$2 $(date -u)"
  node scripts/test-database.mjs
  node_modules/.bin/vitest run --config vitest.integration.ts --reporter verbose \
    --testTimeout=180000 --hookTimeout=60000 --no-file-parallelism \
    tests/{assistant,calendar-recovery}.integration.ts -t 'M8 holdout' > "$out/$2" 2>&1
  grep 'Tests  ' "$out/$2" |tail -1
)
measure "$prev" baseline
measure "$root" candidate
measure "$root" deep
node tests/routing-metrics.mjs "$out"/{baseline,candidate,deep} > "$out/metrics.json"
node - "$out/metrics.json" <<'JS'
const data = require(process.argv[2]);
for (const [name, arm] of Object.entries(data.arms)) console.log(name,arm.summary.all);
const {summary}=data.arms.candidate;
if(summary.all.unsafe || summary.all.unsupported || summary.all.open || summary.time.model ||
  summary.all.needed!==summary.all.askedWhenNeeded || summary.all.unnecessary ||
  summary.all.ok<=data.arms.baseline.summary.all.ok || summary.all.ok<data.arms.deep.summary.all.ok ||
  summary.all.model>data.arms.baseline.summary.all.model) process.exitCode=1;
JS
