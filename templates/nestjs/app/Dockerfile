# syntax=docker/dockerfile:1
# Build from the REPO ROOT:  docker build -f apps/api/Dockerfile -t kit-api .
#
# Stages: pruner (turbo prune) -> builder (install, build, pnpm deploy) -> runtime (distroless).
# Base images are pinned by digest; let Renovate/Dependabot bump them.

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
    CI=true \
    PNPM_STORE_DIR=/pnpm/store
RUN --mount=type=cache,target=/root/.npm \
    npm install -g pnpm@${PNPM_VERSION} turbo@${TURBO_VERSION}
WORKDIR /repo

# ---- pruner: only the workspaces `api` needs (api + @kit/contracts) -------
FROM base AS pruner
COPY . .
RUN turbo prune api --docker

# ---- builder: install (cached on manifests+lockfile), build, deploy -------
FROM base AS builder
# 1) manifests + lockfile only -> this layer is reused until dependencies change
COPY --from=pruner /repo/out/json/ .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile
# 2) sources
COPY --from=pruner /repo/out/full/ .
RUN pnpm turbo run build --filter=api
# 3) self-contained prod tree: dist + production node_modules (workspace deps inlined).
#    --legacy: the non-injected deploy; avoids repo-wide inject-workspace-packages (keeps local dev linking)
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter=api deploy --legacy --prod /out

# ---- runtime: distroless, nonroot, no shell / package manager --------------
FROM ${RUNTIME_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=3001
WORKDIR /app
COPY --from=builder --chown=nonroot:nonroot /out/package.json ./package.json
COPY --from=builder --chown=nonroot:nonroot /out/node_modules ./node_modules
COPY --from=builder --chown=nonroot:nonroot /out/dist ./dist
COPY --from=builder --chown=nonroot:nonroot /out/drizzle ./drizzle
USER 65532:65532
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
# distroless ENTRYPOINT is `node`; the app handles SIGTERM via enableShutdownHooks()
CMD ["--enable-source-maps", "dist/main.js"]
