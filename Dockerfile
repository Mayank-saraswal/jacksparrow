FROM node:22-bookworm-slim AS base
# The Docker context has no trusted Git ref. Missing Railway metadata must
# never silently release main. Only an isolated local build may opt in.
ARG RAILWAY_GIT_BRANCH
ARG RAILWAY_ENVIRONMENT_NAME
ARG HEDWIGS_LOCAL_REHEARSAL
RUN test -z "$RAILWAY_GIT_BRANCH" && test -z "$RAILWAY_ENVIRONMENT_NAME" && test "$HEDWIGS_LOCAL_REHEARSAL" = "offline-only"
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && apt-get clean
WORKDIR /usr/src/app

FROM base AS builder
COPY --from=oven/bun:1 /usr/local/bin/bun /usr/local/bin/bun
COPY package.json bun.lock ./
COPY patches ./patches
COPY prisma ./prisma
RUN bun install --frozen-lockfile
COPY . .
RUN bun run db:generate

ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_TELEMETRY_DISABLED=1 SKIP_ENV_VALIDATION=1 NODE_ENV=production
RUN npm run build

FROM base AS runner
ENV PORT=3000 HOSTNAME=0.0.0.0 NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=builder --chown=node:node /usr/src/app/public ./public
COPY --from=builder --chown=node:node /usr/src/app/.next/standalone ./
COPY --from=builder --chown=node:node /usr/src/app/.next/static ./.next/static
COPY entrypoint.sh ./
USER node
EXPOSE 3000
ENTRYPOINT ["/bin/sh", "entrypoint.sh"]
