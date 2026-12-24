import { readFileSync } from "node:fs";
import { z } from "zod";

// Exported so it is never "unused" once every optional module has been removed.
export const optional = z.string().min(1).optional();
const port = z.coerce.number().int().min(1).max(65535);

/**
 * Every environment variable the API reads, validated once at boot: a missing or malformed value
 * stops the process immediately instead of failing on the first request that needs it.
 * Secrets use the `*_FILE` convention (Swarm/Docker secrets are mounted as files, never as env).
 * Add new variables here, to `.env.example`, to docs/development.md and to turbo.json.
 */
export const envSchema = z.object({
	NODE_ENV: z
		.enum(["development", "test", "production"])
		.default("development"),
	PORT: port.default(3001),
	CORS_ORIGINS: z.string().default("http://localhost:3000"),
	// Added to CORS_ORIGINS: e.g. the desktop app's origins (tauri://localhost).
	CORS_EXTRA_ORIGINS: z.string().default(""),
	// Reverse proxies whose X-Forwarded-For is believed (addresses or CIDR ranges, comma separated).
	TRUSTED_PROXIES: z.string().optional(),
	LOG_LEVEL: z.enum(["debug", "log", "warn", "error"]).default("log"),
	// /docs and /openapi.json: unset means on outside production and off in production.
	DOCS_ENABLED: z
		.enum(["true", "false"])
		.optional()
		.transform((v) => (v === undefined ? undefined : v === "true")),
	THROTTLE_LIMIT: z.coerce.number().int().positive().default(100),
	THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60_000),
	// kit:begin database
	// PostgreSQL. Unset DB_HOST means "no database": the module stays idle and readiness skips it.
	DB_HOST: optional,
	DB_PORT: port.default(5432),
	DB_USER: z.string().min(1).default("kit"),
	DB_NAME: z.string().min(1).default("api"),
	DB_PASSWORD: optional,
	DB_PASSWORD_FILE: optional,
	DB_MIGRATE_ON_START: z
		.enum(["true", "false"])
		.default("true")
		.transform((v) => v === "true"),
	// kit:end database
	// kit:begin cache
	// Valkey/Redis cache. Unset VALKEY_HOST means every cache read is a miss and writes are dropped.
	VALKEY_HOST: optional,
	VALKEY_PORT: port.default(6379),
	VALKEY_PASSWORD: optional,
	VALKEY_PASSWORD_FILE: optional,
	// kit:end cache
	// kit:begin mail
	// Mail. MAIL_PROVIDER=none (default) makes MailService.send() fail with a clear error.
	MAIL_PROVIDER: z.enum(["none", "smtp", "resend"]).default("none"),
	MAIL_FROM: optional,
	SMTP_HOST: optional,
	SMTP_PORT: port.default(1025),
	SMTP_SECURE: z
		.enum(["true", "false"])
		.default("false")
		.transform((v) => v === "true"),
	SMTP_USER: optional,
	SMTP_PASSWORD: optional,
	SMTP_PASSWORD_FILE: optional,
	RESEND_API_KEY: optional,
	RESEND_API_KEY_FILE: optional,
	// kit:end mail
	// kit:begin storage
	// S3-compatible object storage (AWS S3, RustFS, Garage, R2...). Unset STORAGE_BUCKET disables it.
	STORAGE_BUCKET: optional,
	STORAGE_ENDPOINT: optional,
	STORAGE_REGION: z.string().min(1).default("us-east-1"),
	STORAGE_ACCESS_KEY_ID: optional,
	STORAGE_SECRET_ACCESS_KEY: optional,
	STORAGE_SECRET_ACCESS_KEY_FILE: optional,
	STORAGE_FORCE_PATH_STYLE: z
		.enum(["true", "false"])
		.default("true")
		.transform((v) => v === "true"),
	// kit:end storage
	// kit:begin qdrant
	// Qdrant vector database. Unset QDRANT_URL means no client.
	QDRANT_URL: z.url().optional(),
	// May be empty: the deploy stack passes it through even for the bundled Qdrant, which has no key.
	QDRANT_API_KEY: z.string().optional(),
	QDRANT_API_KEY_FILE: optional,
	// kit:end qdrant
	// kit:begin auth
	// Keycloak (OpenID Connect). Unset KEYCLOAK_ISSUER means protected routes answer 503 (fail closed).
	KEYCLOAK_ISSUER: optional,
	KEYCLOAK_AUDIENCE: optional,
	// Whether the AI routes need a signed-in user. Unset means yes in production, no elsewhere.
	AI_REQUIRE_AUTH: z
		.enum(["true", "false"])
		.optional()
		.transform((v) => (v === undefined ? undefined : v === "true")),
	// kit:end auth
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
	// An empty value means unset (`NAME=` in .env, `${NAME:-}` in a stack file).
	const parsed = envSchema.safeParse(
		Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== "")),
	);
	if (!parsed.success) {
		const problems = parsed.error.issues
			.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`)
			.join("\n");
		throw new Error(`Invalid environment:\n${problems}`);
	}
	return parsed.data;
}

/** A secret from `NAME_FILE` (preferred) or `NAME`. */
export function readSecret(value?: string, file?: string): string | undefined {
	if (file) return readFileSync(file, "utf8").trim();
	return value;
}

/** The PostgreSQL connection string, or undefined when no database is configured. */
// kit:begin database
export type DatabaseEnv = Pick<
	Env,
	| "DB_HOST"
	| "DB_PORT"
	| "DB_USER"
	| "DB_NAME"
	| "DB_PASSWORD"
	| "DB_PASSWORD_FILE"
>;

export function databaseUrl(env: DatabaseEnv): string | undefined {
	if (!env.DB_HOST) return undefined;
	const password = readSecret(env.DB_PASSWORD, env.DB_PASSWORD_FILE);
	const auth = password
		? `${encodeURIComponent(env.DB_USER)}:${encodeURIComponent(password)}`
		: encodeURIComponent(env.DB_USER);
	return `postgres://${auth}@${env.DB_HOST}:${env.DB_PORT}/${env.DB_NAME}`;
}
// kit:end database

/** Joins comma-separated origin lists, trimming blanks and duplicates. */
export function parseOrigins(...lists: string[]): string[] {
	return [
		...new Set(
			lists
				.flatMap((list) => list.split(","))
				.map((origin) => origin.trim())
				.filter(Boolean),
		),
	];
}
