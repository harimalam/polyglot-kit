# Development

## Setup

```bash
mise install       # Node, pnpm, Python, uv, buf at the pinned versions
mise run setup     # pnpm install, uv sync, generate gRPC stubs
pnpm dev           # web, api, ai-grpc and the contracts watcher
pnpm dev:mobile    # Expo (separate terminal)
```

`pnpm dev` runs through Turborepo, which builds `@kit/contracts` and generates the gRPC stubs first.

## Ports

| Service           | Port  | Notes                                    |
| ----------------- | ----- | ---------------------------------------- |
| Web               | 3000  |                                          |
| API               | 3001  | Chosen so it does not clash with Next.js |
| AI service (HTTP) | 8000  | `/healthz`                               |
| AI service (gRPC) | 50051 |                                          |

If something else already uses a port, the dev server fails to start. Free the port or set the variable below.

## Environment variables

| Variable                    | Used by | Default                 | Notes                                                                                            |
| --------------------------- | ------- | ----------------------- | ------------------------------------------------------------------------------------------------ |
| `PORT`                      | api     | `3001`                  |                                                                                                  |
| `CORS_ORIGINS`              | api     | `http://localhost:3000` | Comma-separated list of allowed browser origins                                                  |
| `AI_GRPC_ADDRESS`           | api     | `127.0.0.1:50051`       | Where the AI service listens                                                                     |
| `AI_GRPC_TIMEOUT_MS`        | api     | `30000`                 | Deadline for unary gRPC calls                                                                    |
| `AI_GRPC_STREAM_TIMEOUT_MS` | api     | `120000`                | Deadline for streaming calls                                                                     |
| `HOST`                      | ai-grpc | `0.0.0.0`               | HTTP bind address                                                                                |
| `PORT`                      | ai-grpc | `8000`                  | HTTP port                                                                                        |
| `GRPC_ADDRESS`              | ai-grpc | `[::]:50051`            | gRPC bind address                                                                                |
| `NEXT_PUBLIC_API_URL`       | web     | `http://localhost:3001` | **Build time.** Inlined into the client bundle                                                   |
| `EXPO_PUBLIC_API_URL`       | mobile  | `http://localhost:3001` | **Build time.** Android emulator: `http://10.0.2.2:3001`. Physical device: your machine's LAN IP |

### Using a `.env` file

```bash
cp .env.example .env    # gitignored; every default already works locally
```

`mise` loads the root `.env` for every command run under it, and `turbo.json` lists the variables in `globalPassThroughEnv` so Turborepo's strict mode does not strip them. `pnpm dev` therefore picks them up with no extra setup. Without mise, export the variables in your shell.

- `PORT` and `HOST` are deliberately **not** in `.env.example`: the API, web and AI service each have their own default, and one shared variable would collide. Set them per process or per container.
- When you add a variable, add it to `.env.example`, to the table above, and (if it must survive Turborepo strict mode) to `globalPassThroughEnv` in `turbo.json`. `pnpm docs:check` fails if `.env.example` lists a variable this document does not mention.
- `NEXT_PUBLIC_*` and `EXPO_PUBLIC_*` are part of the `build` task's cache key (`turbo.json`), so changing them invalidates cached builds.
- Next.js and Expo also load `.env*` files from their own app folder, per their own conventions. Never commit secrets: `.env*` is gitignored, except `.env.example`.

## Add a feature end to end

Use the **generate** feature as the worked example. To add a new capability (say `summarize`):

1. **Proto.** Add the RPC and messages to `packages/proto/kit/ai/v1/ai.proto`. Use a unique request and response message per RPC (buf lint requires it). Run `pnpm lint:proto`, then `pnpm proto:gen`.
2. **AI service.** Implement the method in `services/ai-grpc/src/ai_grpc/server.py` (async). Add a test in `services/ai-grpc/tests/`.
3. **Contracts.** Add the matching Zod schemas to `packages/contracts/src` and export them from `index.ts`.
4. **BFF.** Add a method to `apps/api/src/ai/ai.service.ts` (gRPC call, deadline, error mapping) and a route in `ai.controller.ts` using `@Body({ schema })`. Add a controller test.
5. **Client.** Add the method to `packages/api-client/src/index.ts` and a test.
6. **Hook.** Add a hook in `packages/features/src` and export it.
7. **UI.** Use the hook from `apps/web` and `apps/mobile`. Keep rendering in the app; share only logic.
8. Run `pnpm check`.

## Testing

| Where                                      | Tool                                             | Run                                         |
| ------------------------------------------ | ------------------------------------------------ | ------------------------------------------- |
| `apps/api`                                 | Vitest (`*.spec.ts` beside code, e2e in `test/`) | `pnpm test` or `pnpm --filter api test:e2e` |
| `packages/api-client`, `packages/features` | Vitest (+ jsdom for hooks)                       | `pnpm test`                                 |
| `services/ai-grpc`                         | pytest (includes a real gRPC round trip)         | `pnpm test`                                 |

## Linting

- **JS/TS/JSON/CSS/Markdown/YAML:** Biome only (`pnpm lint`, `pnpm lint:fix`). Config in `biome.json`, with per-app overrides (NestJS decorators, React Native).
- **Python:** Ruff (`pnpm lint:py`).
- **Proto:** buf (`pnpm lint:proto`). Run through `mise exec`, so buf is found without a global install.
- **Docs:** `pnpm docs:check` (referenced scripts exist, links resolve, no orphan docs).

## Troubleshooting

- **`ModuleNotFoundError: ai_grpc.generated`** or missing stubs: run `pnpm proto:gen`.
- **`buf: command not found`** in a plain shell: use `pnpm lint:proto`, or `mise exec -- buf …`.
- **Mobile `tsc` cannot find CSS modules:** `expo-env.d.ts` is generated; `pnpm --filter mobile typecheck` creates it if missing.
- **Mobile cannot reach the API on a device or emulator:** `localhost` is the device itself. Set `EXPO_PUBLIC_API_URL` (see the table above).
- **pnpm reports ignored build scripts:** decide per package with `pnpm approve-builds` (or `!pkg` to deny); it records the choice in `pnpm-workspace.yaml`.
- **Known warning:** `pnpm peers check` reports a `@react-native/metro-config` version mismatch inside the Expo/React Native toolchain. It is not caused by this repo's code.
