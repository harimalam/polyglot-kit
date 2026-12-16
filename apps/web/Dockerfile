# syntax=docker/dockerfile:1
# Build from the REPO ROOT:  docker build -f apps/web/Dockerfile -t kit-web .
#
# Stages: pruner (turbo prune) -> builder (install + next build, standalone) -> runtime (distroless).
# Requires `output: "standalone"` + `outputFileTracingRoot` in apps/web/next.config.ts.

ARG NODE_IMAGE=node:26-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs26-debian13:nonroot@sha256:98f3e55809fbef854a14bbcfc7a83e70906ff818643b60ff1c997a1c9ff49ac9
ARG PNPM_VERSION=12.0.0
ARG TURBO_VERSION=2.11.14

# ---- base: toolchain only ------------------------------------------------
FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION
ARG TURBO_VERSION
ENV TURBO_TELEMETRY_DISABLED=1 \
    DO_NOT_TRACK=1 \
    NEXT_TELEMETRY_DISABLED=1 \
    CI=true \
    PNPM_STORE_DIR=/pnpm/store
RUN --mount=type=cache,target=/root/.npm \
    npm install -g pnpm@${PNPM_VERSION} turbo@${TURBO_VERSION}
WORKDIR /repo

# ---- pruner: only the workspaces `web` needs ------------------------------
FROM base AS pruner
COPY . .
RUN turbo prune web --docker

# ---- builder --------------------------------------------------------------
FROM base AS builder
COPY --from=pruner /repo/out/json/ .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ .
# NEXT_PUBLIC_* values are inlined into the client bundle at BUILD time:
#   docker build --build-arg NEXT_PUBLIC_API_URL=https://api.example.com ...
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
RUN --mount=type=cache,target=/repo/apps/web/.next/cache \
    pnpm turbo run build --filter=web

# ---- runtime: distroless, nonroot ------------------------------------------
FROM ${RUNTIME_IMAGE} AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
# standalone = server.js + only the traced node_modules; static assets are copied separately
COPY --from=builder --chown=nonroot:nonroot /repo/apps/web/.next/standalone ./
COPY --from=builder --chown=nonroot:nonroot /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nonroot:nonroot /repo/apps/web/public ./apps/web/public
USER 65532:65532
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["apps/web/server.js"]
