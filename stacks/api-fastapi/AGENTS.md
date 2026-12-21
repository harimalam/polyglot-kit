# API (FastAPI)

The API is a FastAPI app managed with `uv` (`uv add`, `uv sync`, never `pip`). Lint and format with Ruff.

- Same contract as the NestJS stack: `GET /healthz` (liveness, no downstream calls), `GET /readyz` (readiness), and one error body `{ statusCode, message, error }` (see `packages/contracts`).
- A dependency registers a readiness check in `app.state.checks`; do not call it from `/healthz`.
- Read configuration from environment variables with the names in `.env.example`. Secrets only server-side.
- Run `pnpm check` before finishing: it runs Ruff and the tests for this app.
