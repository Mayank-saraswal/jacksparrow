#!/usr/bin/env bash
# Disposable loopback pgvector only. Run at repo root with installed dependencies.
set -euo pipefail
port=${1:?Supply disposable PostgreSQL port}
[[ $port =~ ^[1-9][0-9]{3,4}$ && $port -le 65535 ]]
out=$(mktemp -d "${TMPDIR:-/tmp}/temporal-XXXXXXXX")
echo "Results in $out"
root=$PWD
prev=$out/baseline
mkdir "$prev"
git archive e294bc8229f2d15e0ce0d8657a28d15baf9be78d src tests scripts/test-database.mjs prisma mobile/src mobile/package.json mobile/tsconfig.json package.json tsconfig.json vitest.integration.ts | tar -x -C "$prev"
for path in node_modules mobile/node_modules generated; do ln -s "$root/$path" "$prev/$path"; done
cp tests/temporal-bench.ts "$prev/tests/"
sed -i '1iimport {temporalBench} from "./temporal-bench";' "$prev/tests/memory-scenarios.ts"
sed -i '/^    it("exact thread/i\    temporalBench(fake,chat);' "$prev/tests/memory-scenarios.ts"
prefix=hedwigs_testm10replay$(date +%s)$$
measure() (
  unset M8_EVAL M9_ARM M10_PROFILE
  export M10_ARM=$1 TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:$port/$prefix$1"
  if [[ $1 == before ]];then cd "$prev";fi
  echo "$1 $(date -u)"
  node scripts/test-database.mjs
  node_modules/.bin/vitest run --config vitest.integration.ts --reporter verbose \
    --testTimeout=180000 --hookTimeout=60000 --no-file-parallelism \
    tests/assistant.integration.ts -t 'M10 paired' >"$out/$1" 2>&1
  grep 'Tests  ' "$out/$1" |tail -1
)
order=(lexical before hybrid selective large)
case ${2:-full} in
  full) ;;
  reverse) order=(large selective hybrid before lexical) ;;
  pair) order=(before selective) ;;
  *) echo "Expected full, reverse or pair" >&2; exit 2 ;;
esac
for arm in "${order[@]}"; do measure "$arm"; done
node tests/temporal-metrics.mjs "$out" "${2:-full}"
