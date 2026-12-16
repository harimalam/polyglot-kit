# syntax=docker/dockerfile:1
# Build from the REPO ROOT:  docker build -f services/ai-grpc/Dockerfile -t kit-ai-grpc .
#
# Stages: codegen (protoc, throwaway) -> builder (locked, non-editable venv) -> runtime (slim, no uv/protoc).
# Base images are pinned by digest; let Renovate/Dependabot bump them.

ARG PYTHON_IMAGE=python:3.12-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64
ARG UV_IMAGE=ghcr.io/astral-sh/uv:0.13.16@sha256:492bbd8e3e2c99944a4c1d7b27710e89394d969552b744997797029223094c09

FROM ${UV_IMAGE} AS uv

# ---- base: python + uv (build stages only) --------------------------------
FROM ${PYTHON_IMAGE} AS base
COPY --from=uv /uv /uvx /usr/local/bin/
ENV UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_COMPILE_BYTECODE=1 \
    PYTHONDONTWRITEBYTECODE=1

# ---- codegen: generate gRPC stubs from packages/proto ----------------------
FROM base AS codegen
ENV UV_PROJECT_ENVIRONMENT=/opt/codegen-venv \
    UV_NO_SYNC=1
WORKDIR /repo/services/ai-grpc
RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=services/ai-grpc/uv.lock,target=uv.lock \
    --mount=type=bind,source=services/ai-grpc/pyproject.toml,target=pyproject.toml \
    uv sync --frozen --only-group codegen
COPY packages/proto /repo/packages/proto
COPY services/ai-grpc/scripts ./scripts
COPY services/ai-grpc/pyproject.toml services/ai-grpc/uv.lock ./
RUN sh scripts/gen-proto.sh

# ---- builder: production venv (no dev, no codegen), project installed non-editable
FROM base AS builder
ENV UV_PROJECT_ENVIRONMENT=/app/.venv
WORKDIR /app
# 1) third-party deps only -> cached until pyproject.toml / uv.lock change
RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=services/ai-grpc/uv.lock,target=uv.lock \
    --mount=type=bind,source=services/ai-grpc/pyproject.toml,target=pyproject.toml \
    uv sync --frozen --no-install-project --no-dev --no-group codegen
# 2) the project itself (+ generated stubs)
COPY services/ai-grpc/pyproject.toml services/ai-grpc/uv.lock ./
COPY services/ai-grpc/src ./src
COPY --from=codegen /repo/services/ai-grpc/src/ai_grpc/generated ./src/ai_grpc/generated
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-group codegen --no-editable

# ---- runtime: slim, nonroot, no uv / protoc / compilers ---------------------
FROM ${PYTHON_IMAGE} AS runtime
# Pull in Debian security fixes published after the (digest-pinned) base image was built, so the
# image does not ship known-fixed vulnerabilities. Trade-off: the result depends on build date.
# hadolint ignore=DL3005
RUN apt-get update \
 && apt-get -y --no-install-recommends upgrade \
 && apt-get clean \
 && rm -rf /var/lib/apt/lists/*
RUN groupadd --system --gid 10001 app \
 && useradd --system --uid 10001 --gid app --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin app
ENV PATH=/app/.venv/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    HOST=0.0.0.0 \
    PORT=8000 \
    GRPC_ADDRESS=[::]:50051
WORKDIR /app
COPY --from=builder --chown=app:app /app/.venv /app/.venv
USER 10001:10001
EXPOSE 8000 50051
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD ["python", "-c", "import os,sys,urllib.request as u; sys.exit(0 if u.urlopen('http://127.0.0.1:'+os.environ.get('PORT','8000')+'/healthz', timeout=2).status==200 else 1)"]
# One process per container (scale with replicas). Exec form so uvicorn receives SIGTERM.
CMD ["ai-grpc"]
