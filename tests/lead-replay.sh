#!/usr/bin/env bash
# Run at the repository root against a disposable loopback DB with pgvector.
# Five empty databases. No model or provider credentials needed.
set -euo pipefail
base=8f6e816422039c714defe67d1ef036fe64e593f6
port=${1:?Supply disposable Postgres port}
[[ $port =~ ^[1-9][0-9]{3,4}$ && $port -le 65535 ]]
root=$PWD
out=$(mktemp -d "${TMPDIR:-/tmp}/lead-XXXXXXXX")
echo "Results in $out"
prev=$out/m8
mkdir "$prev"
git archive "$base" src tests scripts/test-database.mjs prisma mobile/src mobile/package.json mobile/tsconfig.json package.json tsconfig.json vitest.integration.ts | tar -x -C "$prev"
for path in node_modules mobile/node_modules generated; do ln -s "$root/$path" "$prev/$path"; done
# Insert the same test-only instrument. Archived application code untouched.
cp tests/lead-bench.ts "$prev/tests/"
sed -i '1iimport {leadBench} from "./lead-bench";' "$prev/tests/bot-scenarios.ts"
sed -i '/const fresh = () => (fake.user = randomUUID());/a\    if(process.env.M9_ARM)leadBench(fake,fresh,team,ask,lookup,async()=>{throw Error("M8 cannot override M9")});' "$prev/tests/bot-scenarios.ts"
prefix=hedwigs_testm9replay$(date +%s)$$
measure() (
  unset M8_EVAL
  export M9_ARM=$1 TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:$port/$prefix$1"
  case "$1" in
    before|concat) cd "$prev";;
  esac
  case "$1" in
    before|adaptive|always) export M8_EVAL=candidate;;
  esac
  echo "$1 $(date -u)"
  node scripts/test-database.mjs
  node_modules/.bin/vitest run --config vitest.integration.ts --reporter verbose \
    --testTimeout=180000 --hookTimeout=60000 --no-file-parallelism \
    tests/{assistant,calendar-recovery}.integration.ts -t 'M9 paired|M8 holdout' >"$out/$1" 2>&1
  grep 'Tests  ' "$out/$1" |tail -1
)
node tests/lead-metrics.mjs --order > "$out/order"
while read -r arm; do measure "$arm"; done < "$out/order"
# The three primary-chat controls have identical routing. Reuse the exact
# M8 case grading and aggregation with descriptive names assigned below.
node tests/routing-metrics.mjs "$out"/{before,adaptive,always} >"$out/controls.json"
node tests/lead-metrics.mjs "$out"
