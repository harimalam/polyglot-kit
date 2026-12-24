#!/usr/bin/env node
// npx create-polyglot-kit [directory] [--preset hackathon | --without mobile,mail]
// Downloads the template tarball from GitHub, unpacks it, initializes git, then runs the template's own
// `kit init` (see docs/cli.md) so the choices are applied in one place.
import { spawn, spawnSync } from "node:child_process";
import {
	appendFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import * as p from "@clack/prompts";

const DEFAULT_REPO = "harimalam/polyglot-kit";
const styled = process.stdout.isTTY && !process.env.NO_COLOR;
const wrap = (open, close) => (text) =>
	styled ? `\x1b[${open}m${text}\x1b[${close}m` : text;
const cyan = wrap(36, 39);
const dim = wrap(2, 22);
const bold = wrap(1, 22);

/** What the questions offer. The ids are the kit CLI's feature ids (tools/kit/features.ts). */
const PRESETS = [
	{
		value: "hackathon",
		label: "Hackathon / MVP",
		hint: "web, API, database and the AI service; deploys from one VM",
	},
	{
		value: "solo",
		label: "Product",
		hint: "everything except the desktop app, Keycloak and a vector DB",
	},
	{
		value: "enterprise",
		label: "Enterprise",
		hint: "everything (pgvector, not Qdrant), with dev, staging and prod",
	},
	{ value: "minimal", label: "Minimal", hint: "only NestJS and Next.js" },
	{ value: "custom", label: "Custom", hint: "choose each feature yourself" },
];
const FEATURES = [
	{
		value: "web",
		label: "Web app",
		hint: "Next.js (more stacks planned)",
	},
	{
		value: "api",
		label: "API",
		hint: "NestJS or FastAPI; database, cache, mail, storage and auth live here",
	},
	{
		value: "ai",
		label: "AI",
		hint: "a generate demo; NestJS calls a separate Python gRPC service, FastAPI has it built into the API",
	},
	{
		value: "database",
		label: "Database",
		hint: "PostgreSQL + Drizzle, migrations",
	},
	{ value: "cache", label: "Cache", hint: "Valkey (Redis-compatible)" },
	{ value: "mail", label: "Mail", hint: "SMTP or Resend, Mailpit in dev" },
	{
		value: "storage",
		label: "Object storage",
		hint: "S3-compatible, presigned uploads",
	},
	{
		value: "auth",
		label: "Keycloak auth",
		hint: "token guard, roles, Keycloak stack",
	},
	{
		value: "auth-ui",
		label: "Sign-in screens",
		hint: "login in the web app and the Electron desktop app (needs Keycloak auth)",
	},
	{
		value: "users",
		label: "Users table",
		hint: "stores who signed in (needs Keycloak auth and the database)",
	},
	{
		value: "pgvector",
		label: "Vector DB: pgvector",
		hint: "the vector extension in the API's Postgres (needs the database)",
	},
	{
		value: "qdrant",
		label: "Vector DB: Qdrant",
		hint: "a separate vector database",
	},
	{
		value: "monitoring",
		label: "Monitoring",
		hint: "Grafana, Loki, Tempo, Prometheus (OpenTelemetry)",
	},
	{
		value: "frontend-skills",
		label: "Frontend AI rules",
		hint: "rules and a skill that coding agents follow in web and desktop",
	},
	{ value: "mobile", label: "Mobile app", hint: "Expo for iOS and Android" },
	{ value: "desktop", label: "Desktop app", hint: "macOS, Windows and Linux" },
];
/** Asked for, never assumed: not every project lives on GitHub. */
const GITHUB = {
	value: "github",
	label: "GitHub Actions",
	hint: "CI, deploy and release workflows, with image scanning",
};
/** Pre-selected in the prompts. Every option says whether it is recommended or optional. */
const RECOMMENDED = new Set([
	"web",
	"api",
	"ai",
	"database",
	"cache",
	"mail",
	"storage",
	"frontend-skills",
]);
const withAdvice = (options) =>
	options.map((o) => ({
		...o,
		hint: `${RECOMMENDED.has(o.value) ? "recommended" : "optional"}: ${o.hint}`,
	}));
const APP_IDS = ["web", "api", "ai", "mobile", "desktop"];
const API_ADDON_IDS = [
	"database",
	"cache",
	"mail",
	"storage",
	"auth",
	"auth-ui",
	"users",
	"pgvector",
	"qdrant",
];
const APPS = FEATURES.filter((f) => APP_IDS.includes(f.value));
const ADDONS = FEATURES.filter((f) => !APP_IDS.includes(f.value));
/** Add-ons that run a service of their own: bundled in the project, or one you already have. */
const HOSTING = {
	database: [
		"Bundled PostgreSQL (Docker)",
		"Your own server (RDS, Neon, Supabase...)",
	],
	cache: [
		"Bundled Valkey (Docker)",
		"Your own Valkey or Redis (Upstash, ElastiCache...)",
	],
	mail: ["Bundled Mailpit in dev", "Your own provider (Resend, SES, any SMTP)"],
	storage: [
		"Bundled RustFS in dev",
		"Your own S3 (AWS, R2, MinIO, SeaweedFS...)",
	],
	qdrant: ["Bundled Qdrant (Docker)", "Your own Qdrant (Qdrant Cloud...)"],
	auth: [
		"Bundled Keycloak",
		"An identity provider you already run (any OIDC issuer)",
	],
};
const ENVIRONMENTS = [
	{ value: "dev", label: "dev only", hint: "hackathons: every push deploys" },
	{
		value: "dev,prod",
		label: "dev + prod",
		hint: "recommended for most products",
	},
	{
		value: "dev,staging,prod",
		label: "dev + staging + prod",
		hint: "teams: promote by tag",
	},
];
const PRESET_IDS = ["minimal", "hackathon", "solo", "enterprise"];
/** Optional modules of the separate AI service (NestJS projects with AI). Off unless picked. */
const AI_MODULES = [
	{
		value: "ai-database",
		label: "Database",
		hint: "its own PostgreSQL + pgvector",
	},
	{ value: "ai-cache", label: "Cache", hint: "its own Valkey" },
	{ value: "ai-storage", label: "Object storage", hint: "S3-compatible" },
	{
		value: "ai-pgvector",
		label: "Vector DB: pgvector",
		hint: "needs its database",
	},
	{ value: "ai-qdrant", label: "Vector DB: Qdrant", hint: "its own Qdrant" },
];
const ALL_IDS = [...FEATURES, ...AI_MODULES].map((f) => f.value);

const HELP = `create-polyglot-kit [directory] [options]

  --preset <name>     ${PRESET_IDS.join(" | ")} (skips the questions)
  --without a,b       drop these features (${[...ALL_IDS, "tauri", "electron"].join(", ")}); add -host to
                      keep a module but not its bundled service (database-host, cache-host, ...);
                      api-nest gives you the FastAPI API instead of NestJS
  --github            add GitHub Actions: CI, deploy and release workflows (off by default)
  -y, --yes           accept the defaults (the "solo" preset) without asking
  --no-git            do not initialize a git repository
  --repo owner/name   template repository (default ${DEFAULT_REPO})
  --ref <ref>         release tag, branch or commit to download (default: the latest release)
  --from <path>       use a local git checkout of the template instead of downloading
  -h, --help

With no options you are asked what to keep. Set GITHUB_TOKEN to download from a private repository.`;

class Failure extends Error {}
const fail = (message) => {
	throw new Failure(message);
};

/** Run a command quietly; resolves with its exit code and combined output. */
function sh(cmd, args, options = {}) {
	return new Promise((done) => {
		let out = "";
		const child = spawn(cmd, args, {
			stdio: ["ignore", "pipe", "pipe"],
			...options,
		});
		child.stdout.on("data", (d) => {
			out += d;
		});
		child.stderr.on("data", (d) => {
			out += d;
		});
		child.on("error", (error) =>
			done({ code: 127, out: String(error.message) }),
		);
		child.on("close", (code) => done({ code: code ?? 1, out }));
	});
}

const has = (cmd) =>
	spawnSync(cmd, ["--version"], { stdio: "ignore" }).status === 0;

async function must(label, cmd, args, options) {
	const result = await sh(cmd, args, options);
	if (result.code !== 0)
		fail(
			`${label} failed:\n${result.out.trim().split("\n").slice(-25).join("\n")}`,
		);
}

async function step(message, done, work) {
	const s = p.spinner();
	s.start(message);
	try {
		await work();
		s.stop(done);
	} catch (error) {
		s.error(`${message} failed`);
		throw error;
	}
}

/** The newest published release tag, so users get a tested set and not whatever is on main. */
async function latestRef(repo) {
	const token = process.env.GITHUB_TOKEN;
	const response = await fetch(
		`https://api.github.com/repos/${repo}/releases/latest`,
		{
			headers: {
				accept: "application/vnd.github+json",
				"user-agent": "create-polyglot-kit",
				...(token ? { authorization: `Bearer ${token}` } : {}),
			},
		},
	).catch((error) =>
		fail(`could not reach GitHub: ${error.cause?.code ?? error.message}`),
	);
	if (response.ok) return (await response.json()).tag_name;
	if (response.status === 404) return "main"; // no release yet
	// Never hand out unreleased code because of a rate limit or an outage.
	fail(
		`could not look up the latest release (HTTP ${response.status}). Try again, set GITHUB_TOKEN, or pass --ref <tag>.`,
	);
}

async function download(repo, ref, into) {
	if (!/^[\w.-]+\/[\w.-]+$/.test(repo))
		fail(`--repo must look like owner/name, got "${repo}"`);
	const token = process.env.GITHUB_TOKEN;
	const response = await fetch(
		`https://api.github.com/repos/${repo}/tarball/${encodeURIComponent(ref)}`,
		{
			headers: {
				accept: "application/vnd.github+json",
				"user-agent": "create-polyglot-kit",
				...(token ? { authorization: `Bearer ${token}` } : {}),
			},
			redirect: "follow",
		},
	);
	if (!response.ok)
		fail(
			response.status === 404
				? `could not download ${repo}@${ref} (404). Is the repository public? For a private one set GITHUB_TOKEN.`
				: `download failed: HTTP ${response.status}`,
		);
	const scratch = mkdtempSync(join(tmpdir(), "create-kit-"));
	try {
		const archive = join(scratch, "template.tgz");
		writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
		await must("unpacking the template", "tar", [
			"-xzf",
			archive,
			"-C",
			into,
			"--strip-components=1",
		]);
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}

/** Fetch the template into a scratch folder and join its templates/ into `into`. */
async function fetchInto(into, fetchSource) {
	const source = mkdtempSync(join(tmpdir(), "create-kit-source-"));
	try {
		await fetchSource(source);
		const compose = join(source, "templates", "compose.mjs");
		// Releases before templates/ are already one tree.
		if (existsSync(compose))
			await must("assembling the template", process.execPath, [compose, into]);
		else cpSync(source, into, { recursive: true });
	} finally {
		rmSync(source, { recursive: true, force: true });
	}
}

async function fromLocal(path, into) {
	const scratch = mkdtempSync(join(tmpdir(), "create-kit-"));
	try {
		const archive = join(scratch, "template.tar");
		await must("reading the local checkout", "git", [
			"-C",
			resolve(path),
			"archive",
			"--format=tar",
			"-o",
			archive,
			"HEAD",
		]);
		await must("unpacking the template", "tar", ["-xf", archive, "-C", into]);
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}

function validateDir(value) {
	const name = (value ?? "").trim();
	if (!name) return "Enter a directory name";
	if (!/^[a-z0-9][a-z0-9._-]*$/i.test(basename(resolve(name))))
		return "Use letters, digits, . _ - (no spaces)";
	const dir = resolve(name);
	if (existsSync(dir) && !statSync(dir).isDirectory())
		return `${name} is a file, not a directory`;
	if (existsSync(dir) && existsSync(join(dir, ".git")) && hasDeletions(dir))
		return `${name} has uncommitted deletions: commit or restore them first`;
	if (existsSync(dir) && !isStarterDir(dir))
		return `${name} already has files in it (only a new repository's .git, README, LICENSE and .gitignore are allowed)`;
}

/** Empty, or only what a fresh repository starts with (git init, "Add a README", a license, a .gitignore). */
const STARTER_FILES = new Set([
	".git",
	".gitignore",
	".gitattributes",
	".DS_Store",
	"README",
	"README.md",
	"LICENSE",
	"LICENSE.md",
	"LICENSE.txt",
]);
function isStarterDir(dir) {
	return readdirSync(dir).every((name) => STARTER_FILES.has(name));
}

/** Committing the template on top of these would commit the deletions too. */
function hasDeletions(dir) {
	const status = spawnSync("git", ["status", "--porcelain"], {
		cwd: dir,
		encoding: "utf8",
	});
	return /^(D.|.D) /m.test(status.stdout ?? "");
}

function cancelled(value) {
	if (p.isCancel(value)) {
		p.cancel("Cancelled. Nothing was created.");
		process.exit(130);
	}
	return value;
}

/** Releases before 2.3.0 do not list their API stacks: these are the two they have. */
const OLD_STACKS = [
	{
		id: "api-nest",
		label: "NestJS",
		hint: "recommended: TypeScript, every module is ready",
		default: true,
	},
	{
		id: "api-fastapi",
		label: "FastAPI",
		hint: "Python, one language with your AI code; database, cache, mail, storage, auth and AI included",
	},
];

/** The API stacks of the template in `dir`: every templates/ folder that declares one. */
function apiStacks(dir) {
	const file = join(dir, "tools", "kit", "features.json");
	if (!existsSync(file)) return OLD_STACKS;
	const found = JSON.parse(readFileSync(file, "utf8"))
		.filter((f) => f.stack?.slot === "api")
		.map((f) => ({ id: f.id, ...f.stack }));
	return found.length ? found : OLD_STACKS;
}

/** Ask the questions; returns the kit CLI arguments that apply the answers plus a short description. */
async function ask(stacks) {
	const preset = cancelled(
		await p.select({
			message: "What are you building?",
			options: PRESETS,
			initialValue: "solo",
		}),
	);
	if (preset !== "custom")
		return {
			kitArgs: ["--preset", preset],
			summary: PRESETS.find((x) => x.value === preset)?.label ?? preset,
		};

	// Apps first. The web app and the API are choices too, as long as one of them stays.
	const apps = cancelled(
		await p.multiselect({
			message: "Which apps do you need? (space to toggle, enter to confirm)",
			options: withAdvice(APPS),
			initialValues: ["web", "api", "ai"],
			required: true,
			validate: (picked = []) => {
				if (!picked.includes("web") && !picked.includes("api"))
					return "Keep the web app or the API (or both)";
				if (picked.includes("ai") && !picked.includes("api"))
					return "The AI service is reached through the API: keep the API or drop the AI service";
			},
		}),
	);
	const defaultStack = (stacks.find((s) => s.default) ?? stacks[0]).id;
	let stack = defaultStack;
	if (apps.includes("api")) {
		stack = cancelled(
			await p.select({
				message: "API: which stack?",
				options: stacks.map((s) => ({
					value: s.id,
					label: s.label,
					hint: s.hint,
				})),
				initialValue: defaultStack,
			}),
		);
	}
	let shell = "";
	if (apps.includes("desktop")) {
		shell = cancelled(
			await p.select({
				message: "Desktop: which shell?",
				options: [
					{
						value: "tauri",
						label: "Tauri",
						hint: "recommended: small installers, system webview, Rust",
					},
					{
						value: "electron",
						label: "Electron",
						hint: "all TypeScript, same Chromium everywhere, ~100 MB",
					},
					{ value: "both", label: "Both", hint: "keep both and decide later" },
				],
				initialValue: "tauri",
			}),
		);
	}
	// Database, cache, mail, storage and auth are API modules: no API, no such add-ons.
	const hasApi = apps.includes("api");
	const hasUi = apps.includes("web") || apps.includes("desktop");
	const addons = cancelled(
		await p.multiselect({
			message: "Which add-ons? (recommended ones are pre-selected)",
			options: withAdvice(
				ADDONS.filter(
					(f) =>
						(hasApi || !API_ADDON_IDS.includes(f.value)) &&
						(hasUi || f.value !== "frontend-skills"),
				)
					.concat(GITHUB)
					.map((f) =>
						f.value === "database" && stack === "api-fastapi"
							? { ...f, hint: "PostgreSQL + SQLAlchemy, Alembic migrations" }
							: f,
					),
			),
			initialValues: [
				"database",
				"cache",
				"mail",
				"storage",
				...(hasUi ? ["frontend-skills"] : []),
			].filter((id) => hasApi || !API_ADDON_IDS.includes(id)),
			required: false,
			validate: (picked = []) => {
				if (
					picked.includes("users") &&
					!(picked.includes("auth") && picked.includes("database"))
				)
					return "The users table needs both Keycloak auth and the database";
				if (picked.includes("auth-ui") && !picked.includes("auth"))
					return "Sign-in screens need Keycloak auth";
				if (
					picked.includes("auth-ui") &&
					!apps.includes("web") &&
					!["electron", "both"].includes(shell)
				)
					return "Sign-in screens are for the web app and the Electron app";
				if (picked.includes("pgvector") && !picked.includes("database"))
					return "pgvector needs the database";
			},
		}),
	);
	let aiModules = [];
	if (apps.includes("ai") && stack === defaultStack)
		aiModules = cancelled(
			await p.multiselect({
				message: "AI service: which modules? (optional)",
				options: AI_MODULES,
				initialValues: [],
				required: false,
				validate: (picked = []) => {
					if (picked.includes("ai-pgvector") && !picked.includes("ai-database"))
						return "pgvector needs the database";
				},
			}),
		);
	// Where each service lives. Choosing "own" keeps the code and drops the bundled container.
	const external = [];
	for (const id of addons.filter((a) => HOSTING[a])) {
		const [bundled, own] = HOSTING[id];
		const hosting = cancelled(
			await p.select({
				message: `${FEATURES.find((f) => f.value === id)?.label}: where does it run?`,
				options: [
					{ value: "bundled", label: bundled, hint: "recommended" },
					{ value: "own", label: own },
				],
				initialValue: "bundled",
			}),
		);
		if (hosting === "own") external.push(`${id}-host`);
	}
	const github = addons.includes("github");
	const environments = github
		? cancelled(
				await p.select({
					message: "Deployment environments?",
					options: ENVIRONMENTS,
					initialValue: "dev,prod",
				}),
			)
		: undefined;

	const kept = [...apps, ...addons, ...aiModules];
	const without = ALL_IDS.filter((id) => !kept.includes(id));
	without.push(...external);
	// The default stack stays unless named; naming it means naming every stack that was not picked.
	if (stack !== defaultStack)
		without.push(...stacks.filter((s) => s.id !== stack).map((s) => s.id));
	if (shell === "tauri") without.push("electron");
	if (shell === "electron") without.push("tauri");
	const keptNames = FEATURES.filter((f) => kept.includes(f.value)).map((f) =>
		f.value === "desktop" && shell && shell !== "both"
			? `desktop (${shell})`
			: f.label,
	);
	if (github) keptNames.push(GITHUB.label);
	return {
		kitArgs: ["--without", without.join(",")],
		environments,
		github,
		summary: `Custom: ${
			keptNames
				.map((n) =>
					n === "API" && stack !== defaultStack
						? `API (${stacks.find((s) => s.id === stack)?.label})`
						: n,
				)
				.join(", ") || "core only"
		}${external.length ? ` (own: ${external.map((id) => id.replace("-host", "")).join(", ")})` : ""}${environments ? `; environments ${environments}` : ""}`,
	};
}

/** A README for the new project, listing only what it still contains (the template's own README is about the template). */
function projectReadme(dir, name, source, stacks) {
	const has = (rel) => existsSync(join(dir, rel));
	const state = join(dir, ".kit.json");
	const removed = existsSync(state)
		? (JSON.parse(readFileSync(state, "utf8")).removed ?? [])
		: [];
	const api = stacks.find((s) => !removed.includes(s.id))?.label;
	const apps = [
		["apps/web", "Next.js web app", "http://localhost:3000"],
		["apps/api", `${api} backend-for-frontend`, "http://localhost:3001"],
		["apps/mobile", "Expo mobile app (iOS, Android)", "`pnpm dev:mobile`"],
		[
			"apps/desktop",
			"Desktop app (Vite + React in a Tauri or Electron shell)",
			has("apps/desktop/src-tauri")
				? "`pnpm dev:tauri`"
				: "`pnpm dev:electron`",
		],
		[
			"services/ai-grpc",
			"Python AI service (FastAPI + gRPC)",
			"HTTP :8000, gRPC :50051",
		],
	].filter(([path]) => has(path));
	const docs = [
		["architecture", "how the pieces fit"],
		["development", "environment variables, ports, adding a feature"],
		["api-modules", "database, cache, mail, storage and auth modules"],
		["deployment", "Docker images, health checks, scaling"],
		["hackathon", "one VM, one command (`pnpm bootstrap`)"],
		["infrastructure", "the self-hosted Swarm platform"],
		["desktop", "Tauri or Electron shells: develop, release, sign"],
		["security", "threat model, rotation, leak response"],
		["cli", "add or remove features with `pnpm kit`"],
	].filter(([file]) => has(`docs/${file}.md`));
	return `# ${name}

Created with [create-polyglot-kit](https://github.com/harimalam/polyglot-kit) (${source}). \`pnpm versions\` lists the framework versions you are on.

## What is inside

| Path | What | Runs on |
| --- | --- | --- |
${apps.map(([path, what, where]) => `| \`${path}\` | ${what} | ${where} |`).join("\n")}
| \`packages/*\` | Shared contracts, API client, hooks and design tokens | |

## Quickstart

\`\`\`bash
mise install        # the pinned toolchain (once)
mise run setup      # install dependencies
cp .env.example .env # optional: every default works locally
pnpm dev            # starts everything
\`\`\`

## Commands

| Command | What it does |
| --- | --- |
| \`pnpm dev\` | Run the apps locally |
| \`pnpm check\` | Lint, tests, typecheck: the definition of done |
| \`pnpm test\` | Run the tests |
| \`pnpm build\` | Build everything |
| \`pnpm versions\` | Show the framework versions in use |
| \`pnpm kit list\` | Show the optional features and remove one with \`pnpm kit remove <feature> --yes\` |

## Documentation

${docs.map(([file, what]) => `- [${file}](docs/${file}.md): ${what}.`).join("\n")}
- [AGENTS.md](AGENTS.md): rules for AI coding agents working in this repo.

## License

[MIT](LICENSE). Replace the copyright holder with your own.
`;
}

/**
 * The template ships the project's README (README.project.md), already trimmed by the kit CLI to the
 * chosen features. Releases without it get the short one built here.
 */
function writeReadme(dir, name, source, stacks) {
	const readme = join(dir, "README.md");
	const starter = join(dir, "README.project.md");
	if (!existsSync(starter))
		return writeFileSync(readme, projectReadme(dir, name, source, stacks));
	writeFileSync(
		readme,
		readFileSync(starter, "utf8")
			.replaceAll("{{name}}", () => name)
			.replaceAll("{{source}}", () => source),
	);
	rmSync(starter);
}

/** A typo or an impossible combination must fail before a half-made project exists. */
async function checkWithout(prepared, without) {
	const list = join(prepared, "tools", "kit", "features.json");
	if (!existsSync(list)) return; // a release too old to say
	const known = JSON.parse(readFileSync(list, "utf8")).map((f) => f.id);
	const unknown = without.split(",").filter((id) => id && !known.includes(id));
	if (unknown.length)
		fail(
			`unknown --without name: ${unknown.join(", ")}. Choose from: ${known.join(", ")}`,
		);
	// The kit's own dry run knows which combinations it refuses.
	const dry = await sh(
		process.execPath,
		["tools/kit/cli.ts", "init", "--without", without],
		{ cwd: prepared },
	);
	if (dry.code !== 0) fail(dry.out.trim());
}

async function main() {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			preset: { type: "string" },
			without: { type: "string" },
			yes: { type: "boolean", short: "y", default: false },
			github: { type: "boolean", default: false },
			"no-git": { type: "boolean", default: false },
			repo: { type: "string", default: DEFAULT_REPO },
			ref: { type: "string" },
			from: { type: "string" },
			help: { type: "boolean", short: "h", default: false },
			version: { type: "boolean", short: "v", default: false },
		},
	});
	if (values.help) return void console.log(HELP);
	if (values.version)
		return void console.log(
			JSON.parse(
				readFileSync(new URL("./package.json", import.meta.url), "utf8"),
			).version,
		);
	if (values.preset && !PRESET_IDS.includes(values.preset))
		fail(`unknown preset "${values.preset}" (${PRESET_IDS.join(", ")})`);
	if (values.preset && values.without !== undefined)
		fail("use --preset or --without, not both");

	const interactive =
		process.stdin.isTTY &&
		process.stdout.isTTY &&
		!values.preset &&
		values.without === undefined &&
		!values.yes;
	if (
		!interactive &&
		!process.stdin.isTTY &&
		!values.preset &&
		values.without === undefined &&
		!values.yes
	)
		fail("not interactive: pass --preset <name>, --without a,b or --yes");

	p.intro(
		`${bold(cyan(" create-polyglot-kit "))} ${dim("NestJS + Next.js, plus what you choose")}`,
	);

	if (Number(process.versions.node.split(".")[0]) < 22)
		fail(`Node 22 or newer is required (this is ${process.versions.node})`);
	if (!has("pnpm"))
		fail(
			"pnpm is not installed. Install it (https://pnpm.io/installation, or `corepack enable`), or install mise (https://mise.jdx.dev) and run `mise install`.",
		);
	if (!has("tar")) fail("`tar` is required to unpack the template");

	let name = positionals[0];
	if (name !== undefined) {
		const problem = validateDir(name);
		if (problem) fail(problem);
	} else if (interactive) {
		name = cancelled(
			await p.text({
				message: "Where should we create your project?",
				placeholder: "my-app",
				defaultValue: "my-app",
				validate: (v) => validateDir(v || "my-app"),
			}),
		);
	} else {
		name = "my-app";
		const problem = validateDir(name);
		if (problem) fail(problem);
	}
	const dir = resolve(name);

	// The template is fetched first: its folders decide what can be asked.
	const prepared = mkdtempSync(join(tmpdir(), "create-kit-template-"));
	process.on("exit", () => rmSync(prepared, { recursive: true, force: true }));
	let ref = values.ref;
	await step("Downloading the template", "Template downloaded", async () => {
		if (!values.from) ref ??= await latestRef(values.repo);
		await fetchInto(prepared, (source) =>
			values.from
				? fromLocal(values.from, source)
				: download(values.repo, ref, source),
		);
	});
	const stacks = apiStacks(prepared);
	if (values.without !== undefined)
		await checkWithout(prepared, values.without);

	let choice;
	if (interactive) choice = await ask(stacks);
	else if (values.without !== undefined)
		choice = {
			kitArgs: ["--without", values.without],
			summary: `Custom: without ${values.without || "nothing"}`,
		};
	else
		choice = {
			kitArgs: ["--preset", values.preset ?? "solo"],
			summary: values.preset ?? "solo",
		};

	const useGit = !values["no-git"] && has("git");
	if (!values["no-git"] && !useGit)
		p.log.warn("git was not found: skipping git init");

	if (interactive)
		p.note(
			[
				`${dim("Directory")}  ${relative(process.cwd(), dir) || "."}`,
				`${dim("Setup")}      ${choice.summary}`,
				`${dim("Template")}   ${values.from ?? `${values.repo}@${values.ref ?? "latest release"}`}`,
			].join("\n"),
			"Creating",
		);

	mkdirSync(dir, { recursive: true });
	// A repository you already created keeps its history and its license; the template adds the rest.
	const hasRepo = existsSync(join(dir, ".git"));
	const ownLicenses = readdirSync(dir)
		.filter((name) => name.startsWith("LICENSE"))
		.map((name) => [name, readFileSync(join(dir, name))]);
	const own = (name) =>
		existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "";
	const ownIgnore = own(".gitignore");
	const ownAttributes = own(".gitattributes");
	// A "# name" README from a new repository is replaced; anything more is kept below the new one.
	const readmeText = own("README.md");
	const ownReadme =
		readmeText.split("\n").filter((line) => line.trim()).length > 3
			? readmeText
			: "";
	const keepReadme = () => {
		if (ownReadme) appendFileSync(join(dir, "README.md"), `\n${ownReadme}`);
	};
	try {
		cpSync(prepared, dir, { recursive: true, force: true });
		// Theirs go last, so their rules win.
		for (const [name, text] of [
			[".gitignore", ownIgnore],
			[".gitattributes", ownAttributes],
		])
			if (text) appendFileSync(join(dir, name), `\n${text}`);
		keepReadme();
		if (ref) p.log.info(`Template ${dim(`${values.repo}@${ref}`)}`);

		if (ownLicenses.length) {
			for (const name of readdirSync(dir))
				if (name.startsWith("LICENSE"))
					rmSync(join(dir, name), { force: true });
			for (const [name, text] of ownLicenses)
				writeFileSync(join(dir, name), text);
		}
		// The scaffolder and its publish workflow belong to the template, not to your project.
		rmSync(join(dir, "tools", "create-polyglot-kit"), {
			recursive: true,
			force: true,
		});
		rmSync(join(dir, ".github", "workflows", "publish-create.yml"), {
			force: true,
		});
		// Community files that name the template's maintainers, repository and security contact.
		for (const name of [
			"SECURITY.md",
			"CONTRIBUTING.md",
			"CODEOWNERS",
			"ISSUE_TEMPLATE",
		])
			rmSync(join(dir, ".github", name), { recursive: true, force: true });
		const pkgFile = join(dir, "package.json");
		const pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
		pkg.name = basename(dir).toLowerCase();
		writeFileSync(pkgFile, `${JSON.stringify(pkg, null, "\t")}\n`);

		const identity = [
			"-c",
			"user.name=create-polyglot-kit",
			"-c",
			"user.email=noreply@example.invalid",
		];
		const commit = async (message) => {
			await sh("git", ["add", "-A"], { cwd: dir });
			const first = await sh("git", ["commit", "-q", "-m", message], {
				cwd: dir,
			});
			if (first.code === 0) return true;
			// No git identity configured: commit with a generic one so the tree stays clean.
			return (
				(
					await sh("git", [...identity, "commit", "-q", "-m", message], {
						cwd: dir,
					})
				).code === 0
			);
		};
		let committed = false;
		if (useGit)
			await step(
				hasRepo ? "Using your git repository" : "Initializing git",
				hasRepo ? "Committed to your repository" : "Git repository created",
				async () => {
					if (!hasRepo)
						await must("git init", "git", ["init", "-q", "-b", "main"], {
							cwd: dir,
						});
					committed = await commit("Initial commit from create-polyglot-kit");
				},
			);

		await step(
			"Applying your choices and installing dependencies (about a minute)",
			"Features applied and dependencies installed",
			async () => {
				const args = ["tools/kit/cli.ts", "init", ...choice.kitArgs, "--yes"];
				// Releases before 2.1.0 have no frontend rules, and their kit rejects the unknown name.
				const at = args.indexOf("--without") + 1;
				if (at && !existsSync(join(dir, ".claude", "rules", "frontend.md")))
					args[at] = args[at]
						.split(",")
						.filter((id) => id !== "frontend-skills")
						.join(",");
				// An older release does not know newer names.
				const list = join(dir, "tools", "kit", "features.json");
				if (at && existsSync(list)) {
					const known = new Set(
						JSON.parse(readFileSync(list, "utf8")).map((f) => f.id),
					);
					args[at] = args[at]
						.split(",")
						.filter(
							(id) => known.has(id.replace(/-host$/, "")) || known.has(id),
						)
						.join(",");
				}
				// Releases before 2.7.0 always have GitHub Actions and do not know --with.
				if (
					(values.github || choice.github) &&
					existsSync(list) &&
					readFileSync(list, "utf8").includes('"optIn"')
				)
					args.push("--with", "github");
				if (!committed) args.push("--force");
				await must("the kit CLI", process.execPath, args, { cwd: dir });
				// So `kit add` can fetch the removed files later.
				if (ref && !values.from)
					await must(
						"kit template",
						process.execPath,
						["tools/kit/cli.ts", "template", `${values.repo}@${ref}`],
						{ cwd: dir },
					);
				if (choice.environments)
					await must(
						"kit env",
						process.execPath,
						["tools/kit/cli.ts", "env", choice.environments],
						{ cwd: dir },
					);
				writeReadme(
					dir,
					basename(dir),
					ref ? `template ${ref}` : "local template",
					stacks,
				);
				await sh("pnpm", ["exec", "biome", "format", "--write", "README.md"], {
					cwd: dir,
				});
				keepReadme(); // writeReadme replaced the file
				if (committed) await commit("Choose features with the kit CLI");
				if (!existsSync(join(dir, "node_modules")))
					await must("pnpm install", "pnpm", ["install"], { cwd: dir });
			},
		);
	} catch (error) {
		p.log.error(error instanceof Failure ? error.message : String(error));
		p.log.info(`The project was left in ${dir} so you can inspect it.`);
		process.exit(1);
	}

	const exists = (rel) => existsSync(join(dir, rel));
	const cd = relative(process.cwd(), dir) || ".";
	const steps = [
		`cd ${cd}`,
		"mise install        # pinned Node, pnpm, Python, uv, buf (once)",
		"mise run setup      # install dependencies, generate gRPC stubs",
		`pnpm dev            # ${[exists("apps/web") && "web http://localhost:3000", exists("apps/api") && "api http://localhost:3001"].filter(Boolean).join(", ") || "your apps"}`,
	];
	if (cd === ".") steps.shift();
	const more = [
		`${dim("Verify")}      pnpm check`,
		...(exists("apps/desktop")
			? [
					`${dim("Desktop")}     ${["tauri", "electron"]
						.filter((shell) =>
							exists(
								`apps/desktop/${shell === "tauri" ? "src-tauri" : "electron"}`,
							),
						)
						.map((shell) => `pnpm dev:${shell}`)
						.join("  or  ")}`,
				]
			: []),
		...(exists("apps/mobile") ? [`${dim("Mobile")}      pnpm dev:mobile`] : []),
		`${dim("Change it")}   pnpm kit list   |   pnpm kit remove <feature> --yes`,
		`${dim("Deploy")}      docs/hackathon.md (one VM) or docs/infrastructure.md`,
	];
	const listed = await sh(process.execPath, ["scripts/versions.mjs"], {
		cwd: dir,
	});
	if (listed.code === 0 && listed.out.trim())
		p.note(listed.out.trim(), "Versions you are on (tested together)");
	p.note(`${steps.join("\n")}\n\n${more.join("\n")}`, "Next steps");
	p.outro(`${bold("Your project is ready.")} ${dim("Happy building!")}`);
}

main().catch((error) => {
	if (error instanceof Failure) {
		p.log.error(error.message);
		process.exit(1);
	}
	throw error;
});
