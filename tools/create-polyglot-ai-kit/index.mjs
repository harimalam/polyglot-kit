#!/usr/bin/env node
// npx create-polyglot-ai-kit my-app [--preset hackathon | --without mobile,mail]
// Dependency-free: downloads the template tarball from GitHub, unpacks it, initializes git, then runs the
// template's own `kit init` (see docs/cli.md) so the choices are made in one place.
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

const DEFAULT_REPO = "harimalam/polyglot-ai-kit";
const PRESETS = ["minimal", "hackathon", "solo", "enterprise"];

const HELP = `create-polyglot-ai-kit [directory] [options]

  --preset <name>     ${PRESETS.join(" | ")} (skips the questions)
  --without a,b       drop these features instead (ai, mobile, desktop, tauri, electron, database, cache, mail, storage, auth)
  --no-git            do not initialize a git repository (the kit CLI then needs --force; see docs/cli.md)
  --repo owner/name   template repository (default ${DEFAULT_REPO})
  --ref <ref>         branch, tag or commit to download (default main)
  --from <path>       use a local git checkout of the template instead of downloading
  -h, --help

With no --preset or --without you are asked what to keep. Set GITHUB_TOKEN to download from a private repository.`;

function fail(message) {
	console.error(`\ncreate-polyglot-ai-kit: ${message}`);
	process.exit(1);
}

function run(cmd, args, options = {}) {
	const result = spawnSync(cmd, args, { stdio: "inherit", ...options });
	if (result.error?.code === "ENOENT")
		fail(`"${cmd}" is not installed or not on PATH`);
	return result.status ?? 1;
}

function has(cmd) {
	return spawnSync(cmd, ["--version"], { stdio: "ignore" }).status === 0;
}

async function download(repo, ref, into) {
	if (!/^[\w.-]+\/[\w.-]+$/.test(repo))
		fail(`--repo must look like owner/name, got "${repo}"`);
	const token = process.env.GITHUB_TOKEN;
	const url = `https://api.github.com/repos/${repo}/tarball/${encodeURIComponent(ref)}`;
	const response = await fetch(url, {
		headers: {
			accept: "application/vnd.github+json",
			"user-agent": "create-polyglot-ai-kit",
			...(token ? { authorization: `Bearer ${token}` } : {}),
		},
		redirect: "follow",
	});
	if (!response.ok) {
		fail(
			response.status === 404
				? `could not download ${repo}@${ref} (404). Is the repository public? For a private one set GITHUB_TOKEN.`
				: `download failed: HTTP ${response.status}`,
		);
	}
	const archive = join(
		mkdtempSync(join(tmpdir(), "create-kit-")),
		"template.tgz",
	);
	writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
	if (run("tar", ["-xzf", archive, "-C", into, "--strip-components=1"]) !== 0)
		fail("could not unpack the template (is tar available?)");
	rmSync(join(archive, ".."), { recursive: true, force: true });
}

function fromLocal(path, into) {
	const archive = join(
		mkdtempSync(join(tmpdir(), "create-kit-")),
		"template.tar",
	);
	if (
		run("git", [
			"-C",
			resolve(path),
			"archive",
			"--format=tar",
			"-o",
			archive,
			"HEAD",
		]) !== 0
	)
		fail(`${path} is not a git checkout`);
	if (run("tar", ["-xf", archive, "-C", into]) !== 0)
		fail("could not unpack the template");
	rmSync(join(archive, ".."), { recursive: true, force: true });
}

async function ask(question, fallback) {
	if (!process.stdin.isTTY) return fallback;
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	try {
		return (await rl.question(`${question} (${fallback}) `)).trim() || fallback;
	} finally {
		rl.close();
	}
}

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		preset: { type: "string" },
		without: { type: "string" },
		"no-git": { type: "boolean", default: false },
		repo: { type: "string", default: DEFAULT_REPO },
		ref: { type: "string", default: "main" },
		from: { type: "string" },
		help: { type: "boolean", short: "h", default: false },
	},
});
if (values.help) {
	console.log(HELP);
	process.exit(0);
}
if (values.preset && !PRESETS.includes(values.preset))
	fail(`unknown preset "${values.preset}" (${PRESETS.join(", ")})`);
if (values.preset && values.without !== undefined)
	fail("use --preset or --without, not both");
if (!process.stdin.isTTY && !values.preset && values.without === undefined)
	fail("not interactive: pass --preset <name> or --without a,b");

const name = positionals[0] ?? (await ask("Project directory?", "my-app"));
const dir = resolve(name);
if (existsSync(dir) && readdirSync(dir).length > 0)
	fail(`${dir} already exists and is not empty`);
if (!/^[a-z0-9][a-z0-9._-]*$/i.test(basename(dir)))
	fail(
		`"${basename(dir)}" is not a good directory name (letters, digits, . _ -)`,
	);
mkdirSync(dir, { recursive: true });

console.log(`\nCreating ${dir}`);
if (values.from) fromLocal(values.from, dir);
else await download(values.repo, values.ref, dir);

// The scaffolder and its publish workflow belong to the template, not to your project.
rmSync(join(dir, "tools", "create-polyglot-ai-kit"), {
	recursive: true,
	force: true,
});
rmSync(join(dir, ".github", "workflows", "publish-create.yml"), {
	force: true,
});
const pkgFile = join(dir, "package.json");
const pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
pkg.name = basename(dir).toLowerCase();
writeFileSync(pkgFile, `${JSON.stringify(pkg, null, "\t")}\n`);

function commit(message) {
	run("git", ["add", "-A"], { cwd: dir, stdio: "ignore" });
	const generic = [
		"-c",
		"user.name=create-polyglot-ai-kit",
		"-c",
		"user.email=noreply@example.invalid",
	];
	return (
		run("git", ["commit", "-q", "-m", message], {
			cwd: dir,
			stdio: "ignore",
		}) === 0 ||
		// No git identity configured: commit with a generic one so the tree stays clean.
		run("git", [...generic, "commit", "-q", "-m", message], {
			cwd: dir,
			stdio: "ignore",
		}) === 0
	);
}

let committed = false;
if (!values["no-git"] && has("git")) {
	run("git", ["init", "-q", "-b", "main"], { cwd: dir });
	run("git", ["add", "-A"], { cwd: dir });
	committed = commit("Initial commit from create-polyglot-ai-kit");
	if (!committed)
		console.warn("git commit failed; continuing without a first commit");
}

const kitArgs = ["tools/kit/cli.ts", "init"];
if (values.preset) kitArgs.push("--preset", values.preset, "--yes");
if (values.without !== undefined)
	kitArgs.push("--without", values.without, "--yes");
if (!committed) kitArgs.push("--force");
if (run(process.execPath, kitArgs, { cwd: dir }) !== 0)
	fail(
		`the kit CLI failed; the project is in ${dir} (run \`node tools/kit/cli.ts init\` there to retry)`,
	);

if (committed) commit("Choose features with the kit CLI");
if (!existsSync(join(dir, "node_modules"))) {
	if (!has("pnpm"))
		console.warn(
			"pnpm is not installed: install mise (https://mise.jdx.dev) then run `mise install && pnpm install`",
		);
	else run("pnpm", ["install"], { cwd: dir });
}

const rel = basename(dir);
console.log(`
Done. Next:

  cd ${rel}
  mise install              # pinned Node, pnpm, Python, uv, buf (once)
  pnpm check                # everything passes
  pnpm dev                  # web :3000, api :3001

Change your mind later: pnpm kit list | remove <feature> --yes
Deploy: docs/hackathon.md (one VM, pnpm bootstrap) or docs/infrastructure.md
`);
