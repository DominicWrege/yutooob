# syntax=docker/dockerfile:1

# ── Base ────────────────────────────────────────────────────────────────
FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# Pin pnpm rather than relying on corepack picking a version.
RUN npm install --global pnpm@12.9.0
WORKDIR /app

# ── Dependencies ────────────────────────────────────────────────────────
# Copy only the manifests first so a source change does not reinstall.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches patches
COPY packages/backend/package.json packages/backend/package.json
COPY packages/frontend/package.json packages/frontend/package.json
COPY packages/dev-idp/package.json packages/dev-idp/package.json
RUN pnpm install --frozen-lockfile

# ── Build ───────────────────────────────────────────────────────────────
FROM deps AS build
COPY . .

# Commit id embedded in the SPA's playback error report. Pass it when building:
#   docker build --build-arg YUTOOOB_COMMIT=$(git rev-parse --short HEAD) ...
# Without it the report says "unknown"; the build never fails for this.
ARG YUTOOOB_COMMIT=unknown
ENV YUTOOOB_COMMIT=$YUTOOOB_COMMIT

RUN pnpm --filter @yutooob/backend build \
  && pnpm --filter @yutooob/frontend build

# ── Backend runtime ─────────────────────────────────────────────────────
FROM base AS backend
ENV NODE_ENV=production \
    RUN_MIGRATIONS=true
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/backend/package.json ./packages/backend/package.json
COPY --from=build /app/packages/backend/node_modules ./packages/backend/node_modules
COPY --from=build /app/packages/backend/dist ./packages/backend/dist
COPY --from=build /app/packages/backend/drizzle ./packages/backend/drizzle
WORKDIR /app/packages/backend
EXPOSE 3001
# YouTube answers with 17–19 KiB of response headers and Node's parser (and
# undici) stop at 16 KiB, which breaks Innertube and BotGuard with
# "Headers Overflow Error". `pnpm dev` and the Nix wrapper pass the same flag.
CMD ["node", "--max-http-header-size=65536", "dist/index.js"]

# ── Web (static SPA + reverse proxy) ────────────────────────────────────
FROM nginx:1.29-alpine AS web
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/packages/frontend/dist /usr/share/nginx/html
EXPOSE 80
