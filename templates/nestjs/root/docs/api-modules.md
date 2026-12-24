# API modules

`apps/api` ships common building blocks. Each one is a folder in `apps/api/src/`, is **inert until configured**, has tests, and can be removed with the kit CLI (`pnpm kit remove cache --yes`; see [cli.md](cli.md)). All variables are validated at boot in `src/config/env.ts`; the full list is in [development.md](development.md#environment-variables).

| Module   | Folder      | Turned on by      | Without configuration                                    |
| -------- | ----------- | ----------------- | -------------------------------------------------------- |
| Config   | `config/`   | always            | defaults; a malformed value stops the app at boot        |
| Database | `database/` | `DB_HOST`         | readiness skips it; no queries are made                  | <!-- kit:database --> |
| Cache    | `cache/`    | `VALKEY_HOST`     | every read is a miss, writes are dropped                 | <!-- kit:cache -->    |
| Mail     | `mail/`     | `MAIL_PROVIDER`   | `MailService.send()` fails with a clear 503              | <!-- kit:mail -->     |
| Storage  | `storage/`  | `STORAGE_BUCKET`  | signing fails with a clear 503                           | <!-- kit:storage -->  |
| Auth     | `auth/`     | `KEYCLOAK_ISSUER` | routes using `@Authenticated()` answer 503 (fail closed) | <!-- kit:auth -->     |

Cross-cutting, always on: request ids (`x-request-id`), security headers (helmet), rate limiting (`THROTTLE_*`), JSON logs in production, graceful shutdown, `/healthz` and `/readyz`.

## Config

Add a variable to `envSchema` (Zod), then to `.env.example`, the table in `development.md` and `globalPassThroughEnv` in `turbo.json`; `pnpm docs:check` enforces the last three. Secrets use the `*_FILE` convention: Swarm mounts them as files, never as environment values. Read them with `readSecret()`.

<!-- kit:begin database -->
## Database (Drizzle, PostgreSQL)

```ts
constructor(@InjectDrizzle() private readonly db: Database) {}
await this.db.select().from(items).where(eq(items.id, id));
```

Tables live in `src/database/schema.ts`. Change them, run `pnpm --filter api db:generate`, review the SQL in `apps/api/drizzle/` and commit it. Pending migrations run at startup under a Postgres advisory lock, so several replicas can start together (one migrates, the rest wait). Because old and new replicas overlap during a rolling update, keep migrations backwards compatible: add a column first, stop using the old one in a later release, drop it after that. Set `DB_MIGRATE_ON_START=false` to migrate as a separate release step instead.
<!-- kit:end database -->

<!-- kit:begin cache -->
## Cache

`CacheService.remember(key, ttlSeconds, compute)` returns the cached value or computes and stores it. Put the user id in the key of anything per-user.
<!-- kit:end cache -->

<!-- kit:begin mail -->
## Mail

`MailService.send({ to, subject, text, html })`. Providers: `smtp` (nodemailer; Mailpit locally, UI on port 8025) and `resend` (HTTP API). To add one, implement `MailProvider` and select it in `createMailProvider()`.
<!-- kit:end mail -->

<!-- kit:begin storage -->
## Storage

Files never pass through the API. `StorageService.presignUpload(key, contentType)` returns a short-lived URL the client `PUT`s to; `presignDownload(key)` returns one to read. Keys are validated (no `..`, no leading slash). Namespace by owner (`users/<id>/...`) and check ownership before signing. Locally an S3-compatible server (RustFS) runs from `apps/api/compose.dev.yaml`; in production use any S3 service.
<!-- kit:end storage -->

<!-- kit:begin auth -->
## Auth (Keycloak)

```ts
@Get("reports")
@Authenticated("admin")                       // any valid token, or one of these roles
reports(@CurrentUser() user: AuthUser) { ... }
```

Tokens are verified against the realm's public keys (signature, issuer, expiry, and the audience when `KEYCLOAK_AUDIENCE` is set) before anything is read from them. `GET /auth/me` returns the current user and is the quickest end-to-end check. Run Keycloak from `infra/keycloak` and create a realm and a client; see [infrastructure.md](infrastructure.md).
<!-- kit:end auth -->

### Users table

With auth and the database, a `users` row is created on someone's first authenticated request and updated when their name or email changes. The key is the Keycloak `sub`: reference it from your own tables. Disabling or deleting someone in Keycloak does not change the row.

## Integration tests

Unit tests mock the outside world. Each module has an integration test in `apps/api/test/` (`database`, `cache`, `mail` and `storage`) that talks to the real service and runs only with `INTEGRATION=1`: start `pnpm infra:dev`, export the variables from `.env.example` (plus a bucket created in the storage server), then `INTEGRATION=1 pnpm --filter api test`. They cover migrations, cache round trips, an email arriving in Mailpit, and a presigned upload and download.

## Vector database

Pick either, both or neither.

- **pgvector** uses the API's Postgres: the `vector` extension is turned on at startup and shows in `/readyz`. Query it through Drizzle, which has a `vector` column type.
- **Qdrant** is a separate database: import nothing, inject `QdrantService` and use `client` (null without `QDRANT_URL`). Put the port in the URL. `pnpm infra:dev` starts one.

Filter by the signed-in user's or tenant's id in every query.
