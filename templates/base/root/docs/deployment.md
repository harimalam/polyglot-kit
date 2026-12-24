# Deployment

Production images are provided for `apps/api`, `apps/web` and, if you kept it, `services/ai-grpc`. Mobile and desktop apps are not containerised (build them with EAS or the desktop release workflows).

## Build

The Docker build context is the **repository root** (the pnpm workspace and `packages/proto` need it).

```bash
pnpm docker:build            # all of them
pnpm docker:build:api        # kit-api # kit:api
pnpm docker:build:web        # kit-web # kit:web
pnpm docker:build:ai         # kit-ai-grpc # kit:ai-service
```

Each Dockerfile sits beside its app (for example `apps/api/Dockerfile` and `apps/web/Dockerfile`) and is built with `-f` from the root. `.dockerignore` keeps the context small (a few MB) and keeps secrets and local artifacts out of layers.

<!-- kit:begin web -->
The web image contains no environment-specific values. Its API URL is read at runtime (`API_URL`) and handed to the browser by `/runtime-config.js`, so one image serves every environment:

```bash
docker build -f apps/web/Dockerfile -t kit-web .
docker run -e API_URL=https://api.example.com -p 3000:3000 kit-web
```
<!-- kit:end web -->

## Run

```bash
docker network create kit
docker run -d --name ai  --network kit kit-ai-grpc # kit:ai-service
# kit:begin api
# With the AI service, add: -e AI_GRPC_ADDRESS=ai:50051 # kit:ai-service
docker run -d --name api --network kit -p 3001:3001 -e CORS_ORIGINS=https://app.example.com kit-api
# kit:end api
docker run -d --name web --network kit -p 3000:3000 kit-web # kit:web
```

## Health checks

Every service exposes the same two endpoints. They are intentionally separate from application routes, so changing or protecting a page never breaks a health probe.

| Service       | Port                      | Liveness       | Readiness                                                |
| ------------- | ------------------------- | -------------- | -------------------------------------------------------- |
| `kit-api`     | 3001                      | `GET /healthz` | `GET /readyz` (503 when a registered dependency is down) | <!-- kit:api -->        |
| `kit-web`     | 3000                      | `GET /healthz` | same as liveness                                         | <!-- kit:web -->        |
| `kit-ai-grpc` | 8000 (HTTP), 50051 (gRPC) | `GET /healthz` | `GET /readyz` (503 while starting or draining)           | <!-- kit:ai-service --> |

- **Liveness** (`/healthz`): the process is up and serving. It never depends on other services. The Dockerfile `HEALTHCHECK` of every image probes this endpoint.
- **Readiness** (`/readyz`): dependencies are reachable and the service should receive traffic. Use it for load balancers and orchestrator readiness probes.
- The API is not ready while a dependency it registered (database, cache, the AI service) is down. The Swarm stack routes on `/healthz`, so one lost dependency does not take the whole API offline; use `/readyz` to alert and to gate deploys. <!-- kit:api -->
- **gRPC health protocol:** the AI service also implements the standard `grpc.health.v1.Health` service (`""` and `kit.ai.v1.AiService` report `SERVING`), for Kubernetes native gRPC probes and Envoy. On shutdown it flips to `NOT_SERVING` before draining. <!-- kit:ai-service -->
- **Kubernetes ignores the Dockerfile `HEALTHCHECK`.** Configure `livenessProbe` and `readinessProbe` yourself, pointing at the endpoints above.
- Mobile is not a service and has no health check.

For environment variables see [development.md](development.md#environment-variables).

## How the images are built

- **Node images** (`api`, `web`): `turbo prune` isolates the workspaces the app needs, so the dependency-install layer is cached until the lockfile or a manifest changes. The API ships via `pnpm deploy --legacy --prod` (production dependencies only); the web app ships the Next.js standalone bundle (`output: "standalone"` in `next.config.ts`). The runtime is distroless Node with a numeric non-root user (`65532`), no shell and no package manager.
- **Python image**: `uv sync --frozen`, non-editable, bytecode precompiled. A separate stage generates the gRPC stubs so the protoc plugin (`grpcio-tools`) never reaches the runtime image. Runs as uid `10001` on `python:slim`. <!-- kit:ai-service -->
- **Base images are pinned by digest** in the Dockerfiles. Use Renovate or Dependabot to bump them, otherwise they go stale.
- `pnpm deploy --legacy` is used on purpose: the default mode requires `inject-workspace-packages` repo-wide, which makes local workspace linking copy-based and hurts development. Do not turn that setting on.

The images were verified running with `--read-only --cap-drop=ALL --security-opt no-new-privileges`. The web image needs a writable `/tmp` (`--tmpfs /tmp`).

## Scaling

Self-hosting on Docker Swarm, with per-app stacks, rolling updates and a CI/CD pipeline, is covered in [Infrastructure](infrastructure.md). Principles:

- `api` and `web` are stateless; run more replicas behind a load balancer. Databases and caches are separate, single-replica services.
- **One process per container.** Scale the Python service with replicas, not Uvicorn workers.
- **gRPC load balancing.** gRPC keeps one long-lived HTTP/2 connection, so a plain TCP load balancer pins every request from one API replica to one AI replica. The API's gRPC client uses `round_robin` over DNS and the AI server recycles connections, which is what the Swarm stacks rely on; for Kubernetes use a headless Service. <!-- kit:ai-service -->
- Behind a reverse proxy, set `TRUSTED_PROXIES` to its address or range, or every user shares one rate limit (the Swarm stack already does). The API keeps idle connections for 72 s to avoid sporadic 502s behind load balancers.
- The gRPC link uses plaintext credentials. Keep it on a private network or terminate TLS with a service mesh; add TLS credentials in `apps/api/src/ai/ai.service.ts` and the Python server if you need it. <!-- kit:ai-service -->

## Known limitations

- The web container exits with code 143 on SIGTERM: Next's standalone server stops immediately instead of draining connections.
- No multi-architecture build yet. Image scanning, signing and the pipeline are in [Infrastructure](infrastructure.md).
- OpenTelemetry instrumentation is not added to the apps yet.
