import type { Feature } from "./engine.ts";

/**
 * Everything the CLI can remove. `paths` are deleted; `json` edits JSON files; text files carry
 * `kit:<id>` markers that the engine strips (see engine.ts). The core (apps/api, apps/web and the
 * shared packages they use) is never removable.
 */
export const features: Feature[] = [
	{
		id: "ai",
		title: "AI service",
		description:
			"Python (FastAPI + gRPC) service, the proto contracts, the API's gRPC client and the generate demo in web and mobile",
		paths: [
			"services/ai-grpc",
			"packages/proto",
			"apps/api/src/ai",
			"packages/contracts/src/ai.ts",
			"packages/features/src/use-generate.ts",
			"packages/features/src/use-generate-stream.ts",
			"packages/features/src/use-generate-stream.test.tsx",
			"packages/api-client/src/index.test.ts",
			"apps/web/src/app/demo",
			"apps/web/src/components/generate-demo.tsx",
			"apps/desktop/src/generate-demo.tsx",
			"apps/mobile/src/app/demo.tsx",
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
				values: [
					"AI_GRPC_ADDRESS",
					"AI_GRPC_TIMEOUT_MS",
					"AI_GRPC_STREAM_TIMEOUT_MS",
					"GRPC_ADDRESS",
					"ANTHROPIC_API_KEY",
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
			"apps/api/compose.dev.database.yaml",
		],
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
					"API_POSTGRES_PORT",
				],
			},
		],
	},
	{
		id: "cache",
		title: "Valkey cache",
		description: "Cache module and the API's Valkey in dev and deploy stacks",
		paths: [
			"apps/api/src/cache",
			"apps/api/test/cache.integration.spec.ts",
			"apps/api/compose.dev.cache.yaml",
		],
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
					"API_VALKEY_PORT",
				],
			},
		],
	},
	{
		id: "mail",
		title: "Mail",
		description: "Mail module (SMTP and Resend) and Mailpit in dev",
		paths: ["apps/api/src/mail", "apps/api/test/mail.integration.spec.ts"],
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
					"MAILPIT_SMTP_PORT",
					"MAILPIT_UI_PORT",
				],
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
			"apps/api/compose.dev.storage.yaml",
		],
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
					"API_STORAGE_PORT",
				],
			},
		],
	},
	{
		id: "auth",
		title: "Keycloak authentication",
		description: "Token verification guard, roles, and the Keycloak stack",
		paths: ["apps/api/src/auth", "infra/keycloak"],
		json: [
			{ file: "apps/api/package.json", delete: ["dependencies", "jose"] },
			{
				file: "turbo.json",
				drop: ["globalPassThroughEnv"],
				values: ["KEYCLOAK_ISSUER", "KEYCLOAK_AUDIENCE"],
			},
		],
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
