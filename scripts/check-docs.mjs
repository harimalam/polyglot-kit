// Keeps docs honest. Fails if documentation references a pnpm script or mise task that does
// not exist, links to a missing file, if a doc under docs/ is not linked from the README, or if
// .env.example has a variable that docs/development.md does not mention.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

const docs = [
	"README.md",
	"AGENTS.md",
	...readdirSync("docs")
		.filter((f) => f.endsWith(".md"))
		.map((f) => `docs/${f}`),
];

const scripts = new Set(
	Object.keys(JSON.parse(readFileSync("package.json", "utf8")).scripts),
);
const miseTasks = new Set(
	[
		...readFileSync("mise.toml", "utf8").matchAll(/^\[tasks\.([\w:-]+)\]/gm),
	].map((m) => m[1]),
);
// pnpm subcommands that are not package.json scripts
const pnpmBuiltins = new Set([
	"install",
	"add",
	"remove",
	"exec",
	"dlx",
	"approve-builds",
	"peers",
	"deploy",
	"run",
]);

const errors = [];

for (const file of docs) {
	const text = readFileSync(file, "utf8");

	// Only look inside code: fenced blocks and `inline spans`
	const code = [
		...text.matchAll(/```[\s\S]*?```/g),
		...text.matchAll(/`([^`\n]+)`/g),
	]
		.map((m) => m[0])
		.join("\n");

	for (const m of code.matchAll(/\bpnpm\s+(?:run\s+)?([a-z][\w:-]*)/g)) {
		if (!scripts.has(m[1]) && !pnpmBuiltins.has(m[1])) {
			errors.push(`${file}: "pnpm ${m[1]}" is not a script in package.json`);
		}
	}
	for (const m of code.matchAll(/\bmise\s+run\s+([\w:-]+)/g)) {
		if (!miseTasks.has(m[1]))
			errors.push(`${file}: "mise run ${m[1]}" is not a task in mise.toml`);
	}
	for (const m of text.matchAll(/\]\(([^)\s#]+)(#[^)]*)?\)/g)) {
		const target = m[1];
		if (/^(https?:|mailto:)/.test(target)) continue;
		if (!existsSync(normalize(join(dirname(file), target)))) {
			errors.push(`${file}: broken link "${target}"`);
		}
	}
}

// Every variable in .env.example must be documented in docs/development.md
const envKeys = [
	...readFileSync(".env.example", "utf8").matchAll(/^([A-Z][A-Z0-9_]*)=/gm),
].map((m) => m[1]);
const devDoc = readFileSync("docs/development.md", "utf8");
for (const key of envKeys) {
	if (!devDoc.includes(`\`${key}\``)) {
		errors.push(
			`.env.example: ${key} is not documented in docs/development.md`,
		);
	}
}

const readme = readFileSync("README.md", "utf8");
for (const doc of docs.filter((d) => d.startsWith("docs/"))) {
	if (!readme.includes(`(${doc}`))
		errors.push(`${doc}: not linked from README.md`);
}

if (errors.length) {
	console.error(`docs check failed:\n- ${errors.join("\n- ")}`);
	process.exit(1);
}
console.log(`docs check passed (${docs.length} files)`);
