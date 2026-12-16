# syntax=docker/dockerfile:1.7
# Multi-stage build: the final image contains only production dependencies and the
# compiled code, runs as a non-root user, and has no build tools.

ARG NODE_IMAGE=node:24-alpine

# ---------- 1a. All dependencies (needed to compile) ----------
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---------- 1b. Production dependencies only (built in parallel, cached separately) ----------
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# ---------- 2. Build ----------
FROM deps AS build
COPY . .
RUN npm run build

# ---------- 3. Runtime ----------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app

# The runtime only needs `node`: remove the package managers bundled with the base image
# (smaller attack surface; their own dependencies are a common source of CVEs).
RUN apk add --no-cache tini \
 && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg

COPY --chown=node:node package.json ./package.json
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist

USER node
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/health/live || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
# Migrations in production (pipeline step, before starting the new version):
#   docker run --rm --env-file prod.env <image> node node_modules/typeorm/cli.js \
#     -d dist/infrastructure/database/data-source.js migration:run
CMD ["node", "dist/main.js"]
