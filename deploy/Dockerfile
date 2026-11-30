# syntax=docker/dockerfile:1
# TaskFiber app: Next.js standalone server (pages, API, engine loop) with SQLite. Build from the repository root:
#   docker build -f deploy/Dockerfile -t taskfiber/app:local .
ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
# better-sqlite3 installs a prebuilt binary; the toolchain is only a fallback if none matches.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN node scripts/vendor-ckbolt.mjs check && npm run build

FROM ${NODE_IMAGE} AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3200 HOSTNAME=0.0.0.0 DATABASE_PATH=/data/taskfiber.db
RUN useradd --system --uid 10001 taskfiber && mkdir -p /data && chown taskfiber /data
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/data/samples ./data/samples
USER taskfiber
EXPOSE 3200
VOLUME ["/data"]
CMD ["node", "server.js"]
