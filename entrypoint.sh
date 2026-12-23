#!/bin/sh
set -eu
# Run reviewed migrations separately before switching web or worker traffic.
: "${DATABASE_URL:?Missing pooled database URL}"
: "${DIRECT_URL:?Missing direct database URL for realtime}"
exec node server.js
