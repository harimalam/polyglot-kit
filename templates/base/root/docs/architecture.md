# Architecture

## Request flow

<!-- kit:begin api-nest -->

```
 apps/web ─┐                                   ┌──────────────────────┐
           ├─ HTTP/JSON (+ NDJSON stream) ───► │ apps/api (NestJS BFF)│ ── gRPC ──► services/ai-grpc
  others ─┘        @kit/api-client             └──────────────────────┘             (FastAPI + gRPC)
```

<!-- kit:end api-nest -->
<!-- kit:begin api-fastapi -->

```
 apps/web ─┐                                   ┌────────────────────────┐
           ├─ HTTP/JSON (+ NDJSON stream) ───► │ apps/api (FastAPI BFF) │
  others ─┘        @kit/api-client             └────────────────────────┘
```

<!-- kit:end api-fastapi -->

- **Clients (web, and mobile or desktop if you kept them)** talk only to the BFF, over HTTP with JSON. Streaming responses are NDJSON (one JSON object per line). <!-- kit:api -->
- **The BFF (`apps/api`)** validates input, applies cross-cutting concerns (CORS, later auth), and calls backing services (the AI service over gRPC, if you kept it). It maps gRPC failures to HTTP: `UNAVAILABLE` → 503, `DEADLINE_EXCEEDED` → 504, `INVALID_ARGUMENT` → 400, anything else → 502. <!-- kit:api-nest -->
- **The API (`apps/api`)** validates input, applies CORS, sign-in and rate limits, and calls the model itself (`src/api_app/ai`). <!-- kit:api-fastapi -->
- **The AI service (`services/ai-grpc`)** is one Python process: FastAPI serves `/healthz` over HTTP, and an async `grpc.aio` server runs in the same event loop (started in the FastAPI lifespan). With `ANTHROPIC_API_KEY` set it calls Anthropic, without one it echoes the prompt; change the model in `services/ai-grpc/src/ai_grpc/providers.py`. <!-- kit:ai-service -->

Cancelling a streaming request from the client cancels the gRPC call, so a model is not billed for output nobody reads. <!-- kit:api-nest -->

## Contracts

| Contract    | Lives in                            | Used for                |
| ----------- | ----------------------------------- | ----------------------- |
| Protobuf    | `packages/proto/kit/ai/v1/ai.proto` | BFF ⇄ AI service (gRPC) | <!-- kit:ai-service --> |
| Zod schemas | `packages/contracts/src`            | Clients ⇄ BFF (HTTP)    |

The same shapes are declared in both. There is no generator tying them together, so change both in the same commit. This is a deliberate simplicity trade-off; if the surface grows, generate one from the other. <!-- kit:ai-service -->

## Shared code: logic, not UI

Web, mobile and desktop share everything that is not rendering:

| Package           | Shared logic                                     | Constraint                                                  |
| ----------------- | ------------------------------------------------ | ----------------------------------------------------------- |
| `@kit/contracts`  | Zod schemas and types                            | Built to `dist/` (Node consumes it)                         |
| `@kit/api-client` | Typed BFF client, streaming                      | Source-only; no DOM/React/RN imports                        |
| `@kit/features`   | React hooks (`useGenerate`, `useGenerateStream`) | Source-only; React and TanStack Query are peer dependencies |
| `@kit/tokens`     | Colors, spacing, radii, font sizes               | Plain values only                                           |

UI components are **not** shared. Each app owns its rendering, and both read the same tokens. Sharing UI between Next.js and Expo (react-native-web, Tamagui, Solito) forces a lowest-common-denominator design and locks in a styling system; the trade is not worth it for a general template.

The rule is enforced by Biome (`noRestrictedImports` in `biome.json`): importing `react-dom`, `react-native`, `next/*` or `expo*` inside a shared package fails `pnpm lint`.

Mobile streaming needs `fetch` from `expo/fetch` (the global React Native `fetch` cannot stream bodies). `apps/mobile/src/lib/api.ts` injects it into the client. <!-- kit:mobile -->

## Decisions

- **Biome for JS/TS lint and format.** One fast tool and one config. It also formats Markdown and YAML. Gap: it lacks some framework-specific ESLint rule sets. If you need a specific ESLint plugin, add ESLint to that one app only.
- **NestJS `NodeAdapter`.** Nest 12's own benchmark has it about 5% faster than Fastify and about 50% faster than Express. Switching costs nothing in handler code, so this is not locked in, but do not change it without measuring. <!-- kit:api-nest -->
- **TypeScript 7 for `tsc`, 6 for tools.** `tsc` is TypeScript 7 (`@typescript/native` in the root `package.json`), several times faster. `import "typescript"` resolves to 6.x, pinned once in the `catalog` in `pnpm-workspace.yaml`, because the Expo, Nest and Next toolchains need its JS API.
- **uv + a `codegen` dependency group.** `grpcio-tools` (the protoc plugin) is a build-time group, never installed in the runtime image. `protobuf` is an explicit runtime dependency. <!-- kit:ai-service -->
- **pnpm 12 blocks dependency build scripts.** Approved or denied explicitly in `allowBuilds` (`pnpm-workspace.yaml`). `protobufjs` is denied; its script is not needed.
- **Distroless runtimes.** The Node images run on distroless with a numeric non-root user; Python runs on `python:slim`. Details in [deployment.md](deployment.md).
- **Generated stubs are not committed.** They are produced at dev time (`pnpm proto:gen`), by turbo before `dev`/`test`/`build`, and inside the Docker build. <!-- kit:ai-service -->

## Repository layout

```
apps/
  web/            Next.js App Router
  mobile/         Expo Router (iOS, Android, web) <!-- kit:mobile -->
  api/            NestJS BFF (src/ai = the generate feature) <!-- kit:api-nest -->
  api/            FastAPI BFF (src/api_app, one folder per module) <!-- kit:api-fastapi -->
services/ <!-- kit:ai-service -->
  ai-grpc/        FastAPI + gRPC (src/ai_grpc, tests, scripts/gen-proto.sh) <!-- kit:ai-service -->
packages/
  contracts/      Zod schemas        (built)
  proto/          .proto files       (+ buf.yaml) <!-- kit:ai-service -->
  api-client/     typed BFF client   (source-only)
  features/       React hooks        (source-only)
  tokens/         design tokens      (source-only)
docs/             this documentation
```
