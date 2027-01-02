#!/usr/bin/env bash
# Local only. Invoke from a clean checkout with public control-plane identifiers.
set -euo pipefail
umask 077
test "$(id -u)" != 0
test "$(node -p 'process.versions.node.split(".")[0]')" = 24
test "$(pg_config --version|cut -d' ' -f2|cut -d. -f1)" = 17
if pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1; then exit 1; fi
dir=$(mktemp -d /tmp/hed-owner-next-XXXXXXXX)
echo "Offline test directory $dir"
export PGHOST="$dir/socket" PGUSER=fixture PGDATABASE=hedwigs PGPORT=5432
mkdir "$PGHOST" "$dir/home"
test "$1" = "$(git rev-parse HEAD)"
test -z "$(git status --porcelain)"
env -i PATH="$PATH" HOME="$dir/home" OFFLINE_PROJECT_ID="$OFFLINE_PROJECT_ID" OFFLINE_DIRECT_HOST="$OFFLINE_DIRECT_HOST" \
   node tests/owner-fixture.mjs "$dir" "$1"
host="${OFFLINE_DIRECT_HOST/./-pooler.}"
openssl req -x509 -newkey rsa:2048 -nodes -subj /CN="$host" -addext "subjectAltName=DNS:$host" \
  -keyout "$dir/service.key" -out "$dir/service.crt" -days 1 2>"$dir/tls.log"
openssl req -x509 -newkey rsa:2048 -nodes -subj /CN=localhost -addext "subjectAltName=DNS:localhost" -keyout "$dir/loop.key" -out "$dir/loop.crt" -days 1 2>>"$dir/tls.log"
openssl rand -hex 24 >"$dir/pass"
initdb --username=fixture --locale=C --encoding=UTF8 --auth-local=trust --auth-host=scram-sha-256 --pwfile="$dir/pass" -D "$dir/data" >"$dir/init.log"
pg_ctl -D "$dir/data" -l "$dir/private.log" -o "-k $PGHOST -h 127.0.0.1 -p 5432 -c ssl=on -c ssl_key_file=$dir/service.key -c ssl_cert_file=$dir/service.crt -c max_connections=15 -c shared_buffers=16MB -c log_min_error_statement=panic" -w start
trap 'pg_ctl -D "$dir/data" -m fast -w stop' EXIT
createdb hedwigs
bootstrap(){
 env -i PATH="$PATH" HOME="$dir/home" CHECKPOINT_DISABLE=1 \
   DIRECT_URL="postgresql://fixture:$(cat "$dir/pass")@127.0.0.1:5432/hedwigs" node scripts/bootstrap-neon.mjs
}
. tests/owner-acl.sh
bootstrap >"$dir/migrations" 2>&1
if bootstrap >"$dir/refusal" 2>&1; then exit 1; fi
grep -q 'nonempty' "$dir/refusal"
grep -q "Verified 49 completed" "$dir/migrations"
echo "Fresh PG17 bootstrap applied and repeated bootstrap refused"
env -i PATH="$PATH" TZ=UTC HOME="$dir/home" OFFLINE_INSTANCE="$OFFLINE_INSTANCE" NEXT_TELEMETRY_DISABLED=1 \
  node tests/owner-next.mjs "$dir" "$1" | tee "$dir/results"

grep -Fxq 'Owner-test rehearsal complete' "$dir/results"
