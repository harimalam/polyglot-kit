// Prints the versions this project is on: `pnpm versions` (or --json). Read live from what is installed,
// so it never drifts and only lists what the project still contains (removed features are skipped).
// The template's release workflow attaches the same list to every release.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file) =>
	existsSync(file) ? readFileSync(file, "utf8") : undefined;
const json = (file) => {
	const text = read(file);
	return text ? JSON.parse(text) : undefined;
};
const clean = (range) => String(range).replace(/^[~^>=\s]+/, "");

/** The installed version of an npm package as seen from an app, else the declared range. */
function npm(dir, name) {
	const installed = json(
		join(dir, "node_modules", name, "package.json"),
	)?.version;
	if (installed) return installed;
	const pkg = json(join(dir, "package.json"));
	const range = { ...pkg?.dependencies, ...pkg?.devDependencies }[name];
	return range ? clean(range) : undefined;
}
const mise = (tool) =>
	read("mise.toml")?.match(new RegExp(`^${tool}\\s*=\\s*"([^"]+)"`, "m"))?.[1];
const imageTag = (file, image) =>
	read(file)?.match(new RegExp(`image:\\s*${image}:([^@\\s]+)`))?.[1];
const uv = (name, lock = "services/ai-grpc/uv.lock") =>
	read(lock)?.match(new RegExp(`name = "${name}"\\nversion = "([^"]+)"`))?.[1];

const entries = [
	["API", "NestJS", npm("apps/api", "@nestjs/core")],
	["API", "FastAPI", uv("fastapi", "apps/api/uv.lock")],
	[
		"API",
		"Python",
		existsSync("apps/api/uv.lock") ? mise("python") : undefined,
	],
	["Web", "Next.js", npm("apps/web", "next")],
	["Web", "React", npm("apps/web", "react")],
	["Tooling", "TypeScript", npm(".", "@typescript/native")],
	["Tooling", "Node.js", mise("node")],
	["Tooling", "pnpm", mise("pnpm")],
	["Mobile", "Expo SDK", npm("apps/mobile", "expo")],
	["Mobile", "React Native", npm("apps/mobile", "react-native")],
	["Desktop", "Vite", npm("apps/desktop", "vite")],
	["Desktop", "Tauri", npm("apps/desktop", "@tauri-apps/cli")],
	["Desktop", "Electron", npm("apps/desktop", "electron")],
	[
		"AI service",
		"Python",
		existsSync("services/ai-grpc") ? mise("python") : undefined,
	],
	["AI service", "FastAPI", uv("fastapi")],
	["Database", "Drizzle ORM", npm("apps/api", "drizzle-orm")],
	["Database", "SQLAlchemy", uv("sqlalchemy", "apps/api/uv.lock")],
	[
		"Database",
		"PostgreSQL",
		imageTag("apps/api/compose.dev.database.yaml", "pgvector/pgvector")?.match(
			/pg(\d+)/,
		)?.[1],
	],
	[
		"Cache",
		"Valkey",
		imageTag("apps/api/compose.dev.cache.yaml", "valkey/valkey")?.split("-")[0],
	],
	[
		"Vector database",
		"Qdrant",
		imageTag("apps/api/compose.dev.qdrant.yaml", "qdrant/qdrant"),
	],
	[
		"Auth",
		"Keycloak",
		imageTag("apps/api/compose.dev.auth.yaml", "quay.io/keycloak/keycloak"),
	],
]
	.filter(([, , version]) => version)
	.map(([group, name, version]) => ({ group, name, version }));

if (process.argv.includes("--json")) {
	console.log(JSON.stringify(entries, null, 2));
} else {
	const width = Math.max(...entries.map((e) => e.name.length));
	let group = "";
	for (const e of entries) {
		if (e.group !== group) console.log(`${group ? "\n" : ""}${e.group}`);
		group = e.group;
		console.log(`  ${e.name.padEnd(width)}  ${e.version}`);
	}
}
