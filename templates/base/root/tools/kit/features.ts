import type { Feature } from "./engine.ts";

/**
 * Everything the CLI can remove. `paths` are deleted; `json` edits JSON files; text files carry
 * `kit:<id>` markers that the engine strips (see engine.ts). The core (apps/api, apps/web and the
 * shared packages they use) is never removable.
 */
export const features: Feature[] = [
	{
		id: "ai",
		title: "AI",
		description:
			"The generate demo in web, mobile and desktop, its contracts and hooks, and (FastAPI stack) the API's own AI module. Its part `ai-service` is the separate Python gRPC service the NestJS API calls",
		implies: ["ai-service"],
		// The FastAPI module lives at stacks/api-fastapi until a project switches to that stack.
		optionalPaths: ["apps/api/src/api_app/ai", "apps/api/tests/test_ai.py"],
		paths: [
			"packages/contracts/src/ai.ts",
			"packages/features/src/use-generate.ts",
			"packages/features/src/use-generate-stream.ts",
			"packages/features/src/use-generate-stream.test.tsx",
			"packages/api-client/src/index.test.ts",
			"apps/web/src/app/demo",
			"apps/web/src/components/generate-demo.tsx",
			"apps/desktop/src/generate-demo.tsx",
			"apps/mobile/src/app/demo.tsx",
		],
		json: [
			{
				file: "packages/api-client/package.json",
				set: ["scripts", "test"],
				value: "vitest run --passWithNoTests",
			},
			{
				file: "packages/features/package.json",
				set: ["scripts", "test"],
				value: "vitest run --passWithNoTests",
			},
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: ["ANTHROPIC_API_KEY", "AI_MODEL"],
			},
		],
	},
	{
		id: "ai-service",
		title: "AI service",
		description:
			"The separate Python (FastAPI + gRPC) service, the proto contracts and the NestJS API's gRPC client. Not used with the FastAPI stack, which has AI in the API itself",
		paths: [
			"services/ai-grpc",
			"packages/proto",
			"apps/api/src/ai",
			".github/workflows/deploy-ai.yml",
		],
		json: [
			{ file: "package.json", delete: ["scripts", "proto:gen"] },
			{ file: "package.json", delete: ["scripts", "lint:proto"] },
			{ file: "package.json", delete: ["scripts", "lint:py"] },
			{ file: "package.json", delete: ["scripts", "docker:build:ai"] },
			{
				file: "package.json",
				set: ["scripts", "docker:build"],
				value: "pnpm docker:build:api && pnpm docker:build:web",
			},
			{
				file: "package.json",
				replace: ["scripts", "check"],
				from: " && pnpm lint:py && pnpm lint:proto",
				to: "",
			},
			{
				file: "biome.json",
				drop: ["files", "includes"],
				values: ["!services/ai-grpc/uv.lock"],
			},
			{ file: "turbo.json", delete: ["tasks", "proto:gen"] },
			{
				file: "turbo.json",
				drop: ["tasks", "build", "dependsOn"],
				values: ["proto:gen"],
			},
			{
				file: "turbo.json",
				drop: ["tasks", "test", "dependsOn"],
				values: ["proto:gen"],
			},
			{
				file: "turbo.json",
				drop: ["tasks", "dev", "dependsOn"],
				values: ["proto:gen"],
			},
			{
				file: "apps/api/package.json",
				delete: ["dependencies", "@grpc/grpc-js"],
			},
			{
				file: "apps/api/package.json",
				delete: ["dependencies", "@grpc/proto-loader"],
			},
			{ file: "apps/api/package.json", delete: ["dependencies", "@kit/proto"] },
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: [
					"AI_GRPC_ADDRESS",
					"AI_GRPC_TIMEOUT_MS",
					"AI_GRPC_STREAM_TIMEOUT_MS",
					"GRPC_ADDRESS",
					"OPENAI_API_KEY",
					"AI_VALKEY_PORT",
					"AI_POSTGRES_PORT",
				],
			},
		],
	},
	{
		id: "mobile",
		title: "Mobile app",
		description: "Expo / React Native app (iOS and Android)",
		paths: ["apps/mobile"],
		json: [
			{ file: "package.json", delete: ["scripts", "dev:mobile"] },
			{
				file: "biome.json",
				drop: ["files", "includes"],
				values: ["!apps/mobile/assets"],
			},
			{
				file: "biome.json",
				drop: ["overrides"],
				values: [
					{
						includes: ["apps/mobile/**"],
						linter: { rules: { correctness: { noReactNativeRawText: "off" } } },
					},
				],
			},
			{
				file: "package.json",
				replace: ["scripts", "dev"],
				from: " --filter=!mobile",
				to: "",
			},
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: ["EXPO_PUBLIC_API_URL"],
			},
		],
	},
	{
		id: "desktop",
		title: "Desktop app",
		description:
			"Desktop app for macOS, Windows and Linux (64-bit): one Vite + React frontend with a Tauri shell, an Electron shell, or both. Remove `tauri` or `electron` to pick one; removing both removes this too",
		paths: ["apps/desktop", "docs/desktop.md"],
		implies: ["tauri", "electron"],
		removedWithAll: ["tauri", "electron"],
		json: [
			{
				file: "package.json",
				replace: ["scripts", "dev"],
				from: " --filter=!desktop",
				to: "",
			},
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: ["VITE_API_URL"],
			},
		],
	},
	{
		id: "tauri",
		title: "Desktop shell: Tauri",
		description:
			"Tauri 2 (Rust) shell, small installers and the system webview; released by tauri-v* tags",
		paths: ["apps/desktop/src-tauri", ".github/workflows/release-tauri.yml"],
		edits: [
			{
				file: "apps/api/stack.yaml",
				from: "tauri://localhost,http://tauri.localhost,",
				to: "",
			},
			{
				file: ".env.example",
				from: "tauri://localhost,http://tauri.localhost,",
				to: "",
			},
		],
		json: [
			{ file: "package.json", delete: ["scripts", "dev:tauri"] },
			{ file: "package.json", delete: ["scripts", "lint:rust"] },
			{
				file: "package.json",
				replace: ["scripts", "check"],
				from: " && pnpm lint:rust",
				to: "",
			},
			{ file: "apps/desktop/package.json", delete: ["scripts", "tauri"] },
			{
				file: "apps/desktop/package.json",
				delete: ["devDependencies", "@tauri-apps/cli"],
			},
		],
	},
	{
		id: "electron",
		title: "Desktop shell: Electron",
		description:
			"Electron shell (Chromium + Node), one identical webview on every OS; released by electron-v* tags",
		paths: [
			"apps/desktop/electron",
			"apps/desktop/electron-builder.yml",
			"apps/desktop/vite.electron.config.ts",
			".github/workflows/release-electron.yml",
		],
		edits: [
			{
				file: "apps/api/stack.yaml",
				from: ",app://bundle",
				to: "",
			},
			{ file: ".env.example", from: ",app://bundle", to: "" },
		],
		json: [
			{ file: "package.json", delete: ["scripts", "dev:electron"] },
			{ file: "apps/desktop/package.json", delete: ["main"] },
			{
				file: "apps/desktop/package.json",
				delete: ["scripts", "build:electron"],
			},
			{
				file: "apps/desktop/package.json",
				delete: ["scripts", "electron:dev"],
			},
			{
				file: "apps/desktop/package.json",
				delete: ["scripts", "electron:pack"],
			},
			{
				file: "apps/desktop/package.json",
				replace: ["scripts", "typecheck"],
				from: " && tsc --noEmit -p electron",
				to: "",
			},
			{
				file: "apps/desktop/package.json",
				delete: ["devDependencies", "electron"],
			},
			{
				file: "apps/desktop/package.json",
				delete: ["devDependencies", "electron-builder"],
			},
			{
				file: "apps/desktop/package.json",
				delete: ["devDependencies", "@types/node"],
			},
		],
	},
	{
		id: "database",
		title: "PostgreSQL + Drizzle",
		description:
			"Database module, schema, migrations and the API's Postgres in dev and deploy stacks",
		paths: [
			"apps/api/src/database",
			"apps/api/drizzle",
			"apps/api/drizzle.config.ts",
			"apps/api/src/config/env.database.spec.ts",
			"apps/api/test/database.integration.spec.ts",
		],
		optionalPaths: [
			"apps/api/src/api_app/database",
			"apps/api/alembic.ini",
			"apps/api/tests/test_database.py",
		],
		implies: ["database-host"],
		json: [
			{ file: "apps/api/package.json", delete: ["scripts", "db:generate"] },
			{
				file: "apps/api/package.json",
				delete: ["dependencies", "@nestjs/drizzle"],
			},
			{
				file: "apps/api/package.json",
				delete: ["dependencies", "drizzle-orm"],
			},
			{ file: "apps/api/package.json", delete: ["dependencies", "pg"] },
			{
				file: "apps/api/package.json",
				delete: ["devDependencies", "drizzle-kit"],
			},
			{
				file: "apps/api/package.json",
				delete: ["devDependencies", "@types/pg"],
			},
			{ file: "apps/api/package.json", drop: ["files"], values: ["drizzle"] },
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: [
					"DB_HOST",
					"DB_PORT",
					"DB_USER",
					"DB_NAME",
					"DB_PASSWORD",
					"DB_PASSWORD_FILE",
					"DB_MIGRATE_ON_START",
				],
			},
		],
	},
	{
		id: "database-host",
		title: "Bundled PostgreSQL service",
		description:
			"The Postgres container in dev and the deploy stack. Remove it to use your own server (RDS, Neon, Supabase...) through DB_HOST",
		paths: ["apps/api/compose.dev.database.yaml"],
		json: [
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: ["API_POSTGRES_PORT"],
			},
		],
		edits: [
			{
				file: "apps/api/stack.yaml",
				from: "DB_HOST: api-postgres",
				to: "DB_HOST: ${DB_HOST:?set DB_HOST to your PostgreSQL host}",
			},
			{
				file: ".env.example",
				from: "# PostgreSQL (the compose.dev.yaml database: `pnpm infra:dev`). Leave DB_HOST unset to run without one.",
				to: "# PostgreSQL: your own server (RDS, Neon, Supabase...). Leave DB_HOST unset to run without one.",
			},
			{
				file: ".env.example",
				from: "DB_HOST=127.0.0.1\nDB_PORT=5441\nDB_USER=kit\nDB_NAME=api\nDB_PASSWORD=kit\n",
				to: "# DB_HOST=db.example.com\n# DB_PORT=5432\n# DB_USER=app\n# DB_NAME=app\n# DB_PASSWORD=\n",
			},
			{
				file: "docs/development.md",
				from: " (`5441` for the `compose.dev.yaml` database)",
				to: "",
			},
		],
	},
	{
		id: "cache",
		title: "Valkey cache",
		description: "Cache module and the API's Valkey in dev and deploy stacks",
		paths: ["apps/api/src/cache", "apps/api/test/cache.integration.spec.ts"],
		optionalPaths: [
			"apps/api/src/api_app/cache",
			"apps/api/tests/test_cache.py",
		],
		implies: ["cache-host"],
		json: [
			{ file: "apps/api/package.json", delete: ["dependencies", "ioredis"] },
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: [
					"VALKEY_HOST",
					"VALKEY_PORT",
					"VALKEY_PASSWORD",
					"VALKEY_PASSWORD_FILE",
				],
			},
		],
	},
	{
		id: "cache-host",
		title: "Bundled Valkey service",
		description:
			"The Valkey container in dev and the deploy stack. Remove it to use your own Valkey or Redis (Upstash, ElastiCache...) through VALKEY_HOST",
		paths: ["apps/api/compose.dev.cache.yaml"],
		json: [
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: ["API_VALKEY_PORT"],
			},
		],
		edits: [
			{
				file: "apps/api/stack.yaml",
				from: "VALKEY_HOST: api-valkey",
				to: "VALKEY_HOST: ${VALKEY_HOST:?set VALKEY_HOST to your Valkey or Redis host}",
			},
			{
				file: ".env.example",
				from: "# Cache (Valkey from compose.dev.yaml). Unset VALKEY_HOST to run without one.",
				to: "# Cache: your own Valkey or Redis (Upstash, ElastiCache...). Unset VALKEY_HOST to run without one.",
			},
			{
				file: ".env.example",
				from: "VALKEY_HOST=127.0.0.1\nVALKEY_PORT=6381\n",
				to: "# VALKEY_HOST=cache.example.com\n# VALKEY_PORT=6379\n",
			},
			{
				file: "docs/development.md",
				from: " (`6381` for the `compose.dev.yaml` one)",
				to: "",
			},
		],
	},
	{
		id: "mail",
		title: "Mail",
		description: "Mail module (SMTP and Resend) and Mailpit in dev",
		paths: ["apps/api/src/mail", "apps/api/test/mail.integration.spec.ts"],
		optionalPaths: ["apps/api/src/api_app/mail", "apps/api/tests/test_mail.py"],
		implies: ["mail-host"],
		json: [
			{ file: "apps/api/package.json", delete: ["dependencies", "nodemailer"] },
			{
				file: "apps/api/package.json",
				delete: ["devDependencies", "@types/nodemailer"],
			},
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: [
					"MAIL_PROVIDER",
					"MAIL_FROM",
					"SMTP_HOST",
					"SMTP_PORT",
					"SMTP_SECURE",
					"SMTP_USER",
					"SMTP_PASSWORD",
					"SMTP_PASSWORD_FILE",
					"RESEND_API_KEY",
					"RESEND_API_KEY_FILE",
				],
			},
		],
	},
	{
		id: "mail-host",
		title: "Bundled Mailpit",
		description:
			"The Mailpit container that catches mail in dev. Remove it to send through your own provider (Resend, SES, any SMTP server)",
		paths: [],
		json: [
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: ["MAILPIT_SMTP_PORT", "MAILPIT_UI_PORT"],
			},
		],
		edits: [
			{
				file: ".env.example",
				from: "# Mail: Mailpit catches everything locally (UI http://localhost:8025). Production: smtp or resend.\nMAIL_PROVIDER=smtp\nMAIL_FROM=App <noreply@localhost>\nSMTP_HOST=127.0.0.1\nSMTP_PORT=1025\n",
				to: "# Mail: your own provider, smtp or resend. Unset means sending fails with a clear error.\n# MAIL_PROVIDER=smtp\n# MAIL_FROM=App <noreply@example.com>\n# SMTP_HOST=smtp.example.com\n# SMTP_PORT=587\n",
			},
			{
				file: "docs/development.md",
				from: "SMTP server (Mailpit in development)",
				to: "SMTP server",
			},
		],
	},
	{
		id: "storage",
		title: "Object storage",
		description:
			"S3-compatible storage module (presigned URLs) and RustFS in dev",
		paths: [
			"apps/api/src/storage",
			"apps/api/test/storage.integration.spec.ts",
		],
		optionalPaths: [
			"apps/api/src/api_app/storage",
			"apps/api/tests/test_storage.py",
		],
		implies: ["storage-host"],
		json: [
			{
				file: "apps/api/package.json",
				delete: ["dependencies", "@aws-sdk/client-s3"],
			},
			{
				file: "apps/api/package.json",
				delete: ["dependencies", "@aws-sdk/s3-request-presigner"],
			},
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: [
					"STORAGE_BUCKET",
					"STORAGE_ENDPOINT",
					"STORAGE_REGION",
					"STORAGE_ACCESS_KEY_ID",
					"STORAGE_SECRET_ACCESS_KEY",
					"STORAGE_SECRET_ACCESS_KEY_FILE",
					"STORAGE_FORCE_PATH_STYLE",
				],
			},
		],
	},
	{
		id: "storage-host",
		title: "Bundled S3 storage (RustFS)",
		description:
			"The RustFS container in dev. Remove it to use your own S3-compatible storage (AWS S3, R2, MinIO, SeaweedFS...)",
		paths: ["apps/api/compose.dev.storage.yaml"],
		json: [
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: ["API_STORAGE_PORT"],
			},
		],
		edits: [
			{
				file: ".env.example",
				from: "# Object storage (RustFS from compose.dev.yaml, S3-compatible). Create the bucket once, e.g. with any S3 client.\nSTORAGE_BUCKET=kit-dev\nSTORAGE_ENDPOINT=http://127.0.0.1:9000\nSTORAGE_ACCESS_KEY_ID=kit-dev\nSTORAGE_SECRET_ACCESS_KEY=kit-dev-secret\n",
				to: "# Object storage: your own S3-compatible service. Unset STORAGE_BUCKET disables it.\n# STORAGE_BUCKET=my-bucket\n# STORAGE_ENDPOINT=https://s3.example.com\n# STORAGE_ACCESS_KEY_ID=\n# STORAGE_SECRET_ACCESS_KEY=\n",
			},
			{
				file: "docs/development.md",
				from: "S3-compatible endpoint (RustFS `http://127.0.0.1:9000`); unset for AWS S3",
				to: "S3-compatible endpoint; unset for AWS S3",
			},
		],
	},
	{
		id: "auth",
		title: "Keycloak authentication",
		description: "Token verification guard, roles, and the Keycloak stack",
		paths: ["apps/api/src/auth"],
		optionalPaths: ["apps/api/src/api_app/auth", "apps/api/tests/test_auth.py"],
		implies: ["auth-host"],
		json: [
			{ file: "apps/api/package.json", delete: ["dependencies", "jose"] },
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: ["KEYCLOAK_ISSUER", "KEYCLOAK_AUDIENCE"],
			},
		],
	},
	{
		id: "auth-host",
		title: "Bundled Keycloak",
		description:
			"The Keycloak stack (infra/keycloak). Remove it to use an identity provider you already run (any OpenID Connect issuer: Keycloak, Auth0, Entra...)",
		paths: ["infra/keycloak"],
		edits: [{ file: "infra/scripts/up.sh", from: "|keycloak", to: "" }],
	},
	{
		id: "monitoring",
		title: "Monitoring",
		description:
			"Grafana, Loki, Tempo and Prometheus: a local OpenTelemetry stack for development and the self-hosted observability stack",
		paths: ["infra/observability"],
		json: [
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: ["GRAFANA_PORT", "OTLP_GRPC_PORT", "OTLP_HTTP_PORT"],
			},
		],
		edits: [
			{
				file: "infra/scripts/up.sh",
				from: "|observability",
				to: "",
			},
			{
				file: "docs/development.md",
				from: " and Grafana with OTLP (3030, 4317, 4318)",
				to: "",
			},
		],
	},
	{
		id: "scan",
		title: "Image scanning",
		description:
			"Trivy scan of every image in CI (warns on the one-VM tier, blocks outside dev on the full platform)",
		paths: [],
		edits: [
			{
				file: "docs/infrastructure.md",
				from: "build once (scan, sign)",
				to: "build once (sign)",
			},
			{
				file: "docs/infrastructure.md",
				from: "push `:<sha>`, scan, sign",
				to: "push `:<sha>`, sign",
			},
			{
				file: "docs/hackathon.md",
				from: "Images in GHCR, scanned by Trivy ",
				to: "Images in GHCR ",
			},
		],
	},
	{
		id: "frontend-skills",
		title: "Frontend AI rules and skill",
		description:
			"Rules and an add-a-feature skill that coding agents follow in the web and desktop apps",
		paths: [
			".claude/rules/frontend.md",
			".claude/skills/add-frontend-feature",
			".agents/skills/add-frontend-feature",
		],
		removedWithAll: ["web", "desktop"],
	},
	{
		id: "web",
		title: "Web app (Next.js)",
		description:
			"apps/web, its image, stack and deploy workflow. Keep it unless this project is an API or mobile app only",
		paths: ["apps/web", ".github/workflows/deploy-web.yml"],
		json: [
			{ file: "package.json", delete: ["scripts", "docker:build:web"] },
			{
				file: "package.json",
				replace: ["scripts", "docker:build"],
				from: " && pnpm docker:build:web",
				to: "",
			},
		],
	},
	{
		id: "api",
		title: "API (NestJS)",
		description:
			"apps/api, its image, stack and deploy workflow, and everything that lives in the API: database, cache, mail, storage, auth and the AI service",
		paths: [
			"apps/api",
			"stacks/api-fastapi",
			"docs/api-modules.md",
			".github/workflows/deploy-api.yml",
		],
		implies: ["ai", "database", "cache", "mail", "storage", "auth"],
		json: [
			{ file: "package.json", delete: ["scripts", "docker:build:api"] },
			{
				file: "package.json",
				replace: ["scripts", "docker:build"],
				from: "pnpm docker:build:api && ",
				to: "",
			},
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: [
					"CORS_ORIGINS",
					"CORS_EXTRA_ORIGINS",
					"LOG_LEVEL",
					"THROTTLE_LIMIT",
					"THROTTLE_TTL_MS",
				],
			},
		],
	},
	{
		id: "api-nest",
		title: "API stack: NestJS",
		description:
			"The NestJS API (apps/api). Remove it to use the FastAPI stack instead; the AI service (a separate gRPC service) goes with it, because FastAPI has AI in the API itself",
		paths: [
			"apps/api/.agents",
			"apps/api/.claude",
			"apps/api/.gitignore",
			"apps/api/AGENTS.md",
			"apps/api/CLAUDE.md",
			"apps/api/Dockerfile",
			"apps/api/nest-cli.json",
			"apps/api/package.json",
			"apps/api/src",
			"apps/api/test",
			"apps/api/tsconfig.build.json",
			"apps/api/tsconfig.json",
			"apps/api/vitest.config.e2e.ts",
			"apps/api/vitest.config.ts",
			"apps/api/drizzle",
			"apps/api/drizzle.config.ts",
			"docs/api-modules.md",
		],
		moves: [{ from: "stacks/api-fastapi", to: "apps/api" }],
		excludes: ["api-fastapi"],
	},
	{
		id: "api-fastapi",
		title: "API stack: FastAPI",
		description:
			"The FastAPI API (Python, uv). Removed by default; the template keeps it in stacks/api-fastapi until a project picks it",
		paths: ["stacks/api-fastapi"],
		excludes: ["api-nest", "ai-service"],
	},
	{
		id: "python",
		title: "Python toolchain",
		description:
			"Python and uv in mise.toml: kept while the AI service or the FastAPI API is",
		paths: [],
		removedWithAll: ["ai-service", "api-fastapi"],
	},
];

export const presets: Record<
	string,
	{ description: string; remove: string[]; environments: string }
> = {
	minimal: {
		description: "NestJS + Next.js only",
		remove: [
			"ai",
			"mobile",
			"desktop",
			"database",
			"cache",
			"mail",
			"storage",
			"auth",
			"monitoring",
			"scan",
		],
		environments: "dev,prod",
	},
	hackathon: {
		description:
			"Fastest path: web, api, database and the AI service; one environment (dev)",
		remove: ["mobile", "desktop", "cache", "mail", "storage", "auth"],
		environments: "dev",
	},
	solo: {
		description: "Everything a product needs except desktop and Keycloak",
		remove: ["desktop", "auth"],
		environments: "dev,prod",
	},
	enterprise: {
		description: "Everything, with dev, staging and prod",
		remove: [],
		environments: "dev,staging,prod",
	},
};
