#!/bin/sh
set -eu
# Run reviewed migrations separately before switching web or worker traffic.
: "${DATABASE_URL:?Missing pooled database URL}"
: "${DIRECT_URL:?Missing direct database URL for realtime}"
: "${APP_URL:?Missing public origin}"
: "${CORSAIR_KEK:?Missing encryption key}"
: "${CLERK_SECRET_KEY:?Missing Clerk secret}"
: "${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:?Missing Clerk publishable key}"
exec node server.js
