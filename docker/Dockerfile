# Base for the pnpm stages. Node 25+ ships without corepack, so install the
# exact pnpm that package.json's "packageManager" field pins.
FROM node:26-alpine AS pnpm
ENV CI=true
# Hoisted gives a flat node_modules (no symlinks into .pnpm), so native modules
# resolve at a fixed path. Set for every pnpm stage, so the builder's pnpm sees
# the same layout the deps stage installed. (pnpm 11+ reads only auth and
# registry settings from .npmrc.)
ENV pnpm_config_node_linker=hoisted
WORKDIR /app
COPY package.json ./
RUN npm install -g --ignore-scripts "$(node -p 'require("./package.json").packageManager')"

# Stage 1 — install deps
FROM pnpm AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# Stage 2 — build
FROM pnpm AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# DB client opens at module eval time — directory must exist for the build to succeed
RUN mkdir -p data
# Build Next.js (standalone output) — skip env validation; secrets are runtime-only
RUN SKIP_ENV_VALIDATION=1 pnpm build
# Build worker — bundle all deps into one CJS file. Externalized: the native
# module, and node-cron, whose ESM build resolves its daemon from
# import.meta.url (undefined in a CJS bundle); at runtime require() loads its
# CJS build, which finds daemon.cjs beside itself.
RUN pnpm exec esbuild src/worker/index.ts \
  --bundle --platform=node --target=node26 \
  --format=cjs --outfile=dist/worker/index.js \
  --external:better-sqlite3 --external:node-cron
# root package.json has "type":"module"; override for the CJS bundle
RUN echo '{"type":"commonjs"}' > dist/package.json

# Stage 3 — runtime
FROM node:26-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
# Bind to all interfaces so the health check can reach 127.0.0.1
ENV HOSTNAME=0.0.0.0

# Pre-create /data with correct ownership so Docker initialises the named
# volume with uid 1000 (node) on first mount — litestream runs as the same uid
RUN apk add --no-cache curl
RUN mkdir -p /data && chown node:node /data

# Next.js standalone bundle
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# Worker dist
COPY --from=builder /app/dist ./dist

# Drizzle migrations (migrate() runs at startup from client.ts)
COPY --from=builder /app/drizzle ./drizzle

# Native sqlite3 bindings (flat layout from hoisted install)
COPY --from=deps /app/node_modules/better-sqlite3 ./node_modules/better-sqlite3
COPY --from=deps /app/node_modules/bindings ./node_modules/bindings
COPY --from=deps /app/node_modules/file-uri-to-path ./node_modules/file-uri-to-path

# Worker's external scheduler (no dependencies of its own)
COPY --from=deps /app/node_modules/node-cron ./node_modules/node-cron

USER node
EXPOSE 3000
CMD ["node", "server.js"]
