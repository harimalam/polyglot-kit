import { execFileSync, spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { apply, type Feature, plan } from "./engine.ts";

export interface TemplateSource {
	repo: string;
	ref: string;
}

/** Nothing in it but what is rebuilt anyway (dependencies, caches): safe to delete with the folder. */
function onlyRebuildable(dir: string): boolean {
	return readdirSync(dir, { withFileTypes: true }).every(
		(entry) =>
			entry.isDirectory() &&
			(IGNORE_DIRS.has(entry.name) ||
				entry.name.endsWith("_cache") ||
				onlyStubs(join(dir, entry.name)) ||
				onlyRebuildable(join(dir, entry.name))),
	);
}

/** The gRPC stubs `pnpm proto:gen` writes (gitignored): nothing of yours. */
function onlyStubs(dir: string): boolean {
	return (
		basename(dir) === "generated" &&
		readdirSync(dir, { withFileTypes: true }).every((entry) =>
			entry.isDirectory()
				? entry.name === "__pycache__"
				: /^__init__\.py$|_pb2(_grpc)?\.pyi?$/.test(entry.name),
		)
	);
}

/** Removing a feature's last file leaves its folder behind; remove the empty folders up to the root. */
function pruneEmptyDirs(dir: string, root: string): void {
	let current = dir;
	while (current !== root && current.startsWith(root)) {
		if (!existsSync(current) || !onlyRebuildable(current)) return;
		rmSync(current, { recursive: true });
		current = dirname(current);
	}
}

/** Never merged: dependencies and caches are rebuilt, and the state file is written by the CLI. */
const IGNORE_DIRS = new Set([
	"node_modules",
	".git",
	".turbo",
	".next",
	".venv",
	"dist",
	"target",
	"__pycache__",
]);
/** README.md is yours: create-polyglot-kit writes one for your project, and the template's is about the template. */
const IGNORE_FILES = new Set([
	"pnpm-lock.yaml",
	"uv.lock",
	".kit.json",
	"README.md",
	// create-polyglot-kit turns it into README.md and deletes it.
	"README.project.md",
]);

/** The features to keep after adding `ids`: a desktop shell needs `desktop`; `desktop` alone brings both shells. */
export function featuresAfterAdd(
	all: Feature[],
	removed: string[],
	ids: string[],
): string[] {
	const known = new Set(all.map((f) => f.id));
	for (const id of ids) {
		if (!known.has(id)) throw new Error(`Unknown feature "${id}"`);
	}
	const add = new Set(ids);
	// A feature and the parts it implies (desktop: tauri/electron; database: its bundled service).
	// Adding the whole brings every part; adding a part brings the whole.
	for (const whole of all) {
		const parts = whole.implies ?? [];
		if (add.has(whole.id) && !parts.some((part) => add.has(part)))
			for (const part of parts) add.add(part);
		if (parts.some((part) => add.has(part))) add.add(whole.id);
	}
	const kept = new Set(
		all.map((f) => f.id).filter((id) => !removed.includes(id)),
	);
	// A kept feature rules out what it excludes: adding the whole `ai` must not drag the NestJS-only
	// AI service into a FastAPI project (unless you ask for that one by name).
	for (const id of kept)
		for (const other of all.find((f) => f.id === id)?.excludes ?? [])
			if (add.has(other) && !ids.includes(other)) add.delete(other);
	// Adding a feature brings what it cannot work without.
	for (const id of add)
		for (const needed of all.find((f) => f.id === id)?.requires ?? [])
			add.add(needed);
	// An API that comes back needs a stack: the default one, unless you named another.
	for (const f of all.filter((f) => f.stack?.default)) {
		const present = (id: string) => add.has(id) || kept.has(id);
		const slot = all.filter((x) => x.stack?.slot === f.stack?.slot);
		if (f.requires?.every(present) && !slot.some((x) => present(x.id)))
			add.add(f.id);
	}
	for (const id of add) kept.add(id);
	// Alternatives (two API stacks): the one you add pushes out the one it replaces.
	for (const id of add)
		for (const other of all.find((f) => f.id === id)?.excludes ?? []) {
			if (add.has(other)) continue;
			// What only the replaced stack provides (its modules, and their services) goes with it.
			const drop = (id: string) => {
				if (add.has(id) || !kept.delete(id)) return;
				for (const dep of all.find((f) => f.id === id)?.implies ?? [])
					drop(dep);
			};
			drop(other);
		}
	// A part that needs one stack (the AI service needs NestJS) returns with its whole on that stack.
	for (const part of all) {
		const needs = part.needsStack;
		if (!needs) continue;
		const whole = all.some(
			(f) => kept.has(f.id) && f.implies?.includes(part.id),
		);
		if (kept.has(needs.stack) && whole) kept.add(part.id);
		const slot = all.find((f) => f.id === needs.stack)?.stack?.slot;
		const other = all.some(
			(f) => kept.has(f.id) && f.id !== needs.stack && f.stack?.slot === slot,
		);
		if (other && kept.has(part.id)) throw new Error(needs.message);
	}
	return [...kept];
}

/** Everything the template does not own: the removed set that produces a tree with exactly `keep`. */
export function removedFor(all: Feature[], keep: string[]): string[] {
	const wanted = new Set(keep);
	return all.map((f) => f.id).filter((id) => !wanted.has(id));
}

function files(root: string, dir = root, out: string[] = []): string[] {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.isDirectory()) {
			if (!IGNORE_DIRS.has(entry.name)) files(root, join(dir, entry.name), out);
		} else if (!IGNORE_FILES.has(entry.name)) {
			out.push(join(dir, entry.name).slice(root.length + 1));
		}
	}
	return out;
}

function lockfiles(root: string, dir = root, out: string[] = []): string[] {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.isDirectory()) {
			if (!IGNORE_DIRS.has(entry.name))
				lockfiles(root, join(dir, entry.name), out);
		} else if (entry.name === "uv.lock") {
			out.push(join(dir, entry.name).slice(root.length + 1));
		}
	}
	return out;
}

function read(path: string): Buffer | null {
	return existsSync(path) ? readFileSync(path) : null;
}

const same = (a: Buffer | null, b: Buffer | null) =>
	a === b || (a !== null && b !== null && a.equals(b));
const isText = (b: Buffer) => !b.includes(0);

export interface MergeResult {
	written: string[];
	deleted: string[];
	merged: string[];
	conflicts: string[];
	skipped: string[];
}

/**
 * Three-way merge of the project (ours) with the template as it should look now (theirs), relative to the
 * template as it looked when the project last matched it (base). A file you did not touch is replaced; one
 * you did touch is merged line by line, and left with conflict markers if both sides changed the same lines.
 */
/** Python is reformatted after a removal, which only moves blank lines: that is not an edit of yours. */
function sameIgnoringBlankLines(
	name: string,
	a: Buffer | string | null,
	b: Buffer | string | null,
): boolean {
	if (!name.endsWith(".py") || a === null || b === null) return false;
	const squeeze = (x: Buffer | string) =>
		x
			.toString()
			.split("\n")
			.filter((line) => line.trim())
			.join("\n");
	return squeeze(a) === squeeze(b);
}

export function merge(
	project: string,
	base: string,
	target: string,
	dry = false,
): MergeResult {
	const result: MergeResult = {
		written: [],
		deleted: [],
		merged: [],
		conflicts: [],
		skipped: [],
	};
	const names = new Set([...files(base), ...files(target)]);
	for (const name of [...names].sort()) {
		const b = read(join(base, name));
		const t = read(join(target, name));
		if (same(b, t)) continue; // the template did not change this file
		const o = read(join(project, name));
		if (same(o, t)) continue;
		const dest = join(project, name);
		if (same(o, b) || sameIgnoringBlankLines(name, o, b)) {
			if (t === null) {
				if (!dry) {
					rmSync(dest, { force: true });
					pruneEmptyDirs(dirname(dest), project);
				}
				result.deleted.push(name);
			} else {
				if (!dry) {
					mkdirSync(dirname(dest), { recursive: true });
					// Keep scripts executable: the mode applies only to a file that is new here.
					writeFileSync(dest, t, { mode: statSync(join(target, name)).mode });
				}
				result.written.push(name);
			}
			continue;
		}
		// You changed it, and so did the template.
		if (o && t && isText(o) && isText(t) && (!b || isText(b))) {
			const scratch = mkdtempSync(join(tmpdir(), "kit-merge-"));
			try {
				const ours = join(scratch, "ours");
				const original = join(scratch, "base");
				const theirs = join(scratch, "theirs");
				writeFileSync(ours, o);
				writeFileSync(original, b ?? "");
				writeFileSync(theirs, t);
				const out = spawnSync(
					"git",
					[
						"merge-file",
						"-p",
						"-L",
						name,
						"-L",
						"template (before)",
						"-L",
						"template (now)",
						ours,
						original,
						theirs,
					],
					{ encoding: "buffer" },
				);
				if (out.status === null || out.status < 0 || out.status > 127)
					throw new Error(`git merge-file failed on ${name}`);
				if (!dry) writeFileSync(dest, out.stdout);
				(out.status === 0 ? result.merged : result.conflicts).push(name);
			} finally {
				rmSync(scratch, { recursive: true, force: true });
			}
			continue;
		}
		result.skipped.push(name); // deleted by you, or binary: leave your version alone
	}
	// A lockfile is never merged, but one whose project folder is gone from the template goes too.
	if (!dry)
		for (const lock of lockfiles(base)) {
			if (existsSync(join(target, lock))) continue;
			const mine = join(project, lock);
			if (!existsSync(mine)) continue;
			rmSync(mine, { force: true });
			result.deleted.push(lock);
			pruneEmptyDirs(dirname(mine), project);
		}
	return result;
}

/** Releases with templates/ are joined into one tree; older ones already are one. */
function composeInPlace(dir: string) {
	if (!existsSync(join(dir, "templates", "compose.mjs"))) return;
	const source = `${dir}-source`;
	renameSync(dir, source);
	execFileSync(process.execPath, [
		join(source, "templates", "compose.mjs"),
		dir,
	]);
	rmSync(source, { recursive: true, force: true });
}

/** A pristine copy of the template, as it was released at `source`, or from a local checkout. */
export function fetchTemplate(
	into: string,
	source: TemplateSource | undefined,
	from: string | undefined,
) {
	mkdirSync(into, { recursive: true });
	if (from) {
		const archive = join(into, "..", `${into.split("/").pop()}.tar`);
		execFileSync("git", [
			"-C",
			resolve(from),
			"archive",
			"--format=tar",
			"-o",
			archive,
			"HEAD",
		]);
		execFileSync("tar", ["-xf", archive, "-C", into]);
		rmSync(archive, { force: true });
		composeInPlace(into);
		return;
	}
	if (!source)
		throw new Error(
			"This project does not record which template release it came from. Pass --from <path to a template checkout>.",
		);
	const token = process.env.GITHUB_TOKEN;
	const archive = `${into}.tgz`;
	const url = `https://api.github.com/repos/${source.repo}/tarball/${source.ref}`;
	const args = ["-fsSL", "-o", archive, url];
	// The token goes through stdin: an argument shows in `ps` and in the error if curl fails.
	if (token) args.unshift("-H", "@-");
	execFileSync("curl", args, {
		input: token ? `Authorization: Bearer ${token}` : "",
	});
	execFileSync("tar", ["-xzf", archive, "--strip-components=1", "-C", into]);
	rmSync(archive, { force: true });
	composeInPlace(into);
}

/** Build the pristine template with `removed` taken out, formatted the way the project is. */
export function build(
	pristine: string,
	into: string,
	all: Feature[],
	removed: string[],
	projectRoot: string,
) {
	execFileSync("cp", ["-a", `${pristine}/.`, into], { stdio: "ignore" });
	if (removed.length) apply(into, all, plan(into, all, removed).removed);
	spawnSync(
		join(projectRoot, "node_modules", ".bin", "biome"),
		["check", "--write", "--no-errors-on-unmatched", "."],
		{ cwd: into, stdio: "ignore" },
	);
}

/**
 * Keep the README's "Documentation" list in step with docs/: drop links to docs that were removed, and list
 * docs that came back (the docs check requires every doc to be linked from the README).
 */
export function syncReadmeDocs(root: string) {
	const readme = join(root, "README.md");
	const docsDir = join(root, "docs");
	if (!existsSync(readme) || !existsSync(docsDir)) return;
	const lines = readFileSync(readme, "utf8").split("\n");
	const start = lines.findIndex((l) => /^## Documentation\s*$/.test(l));
	if (start < 0) return;
	let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
	if (end < 0) end = lines.length;
	const present = new Set(
		readdirSync(docsDir).filter((f) => f.endsWith(".md")),
	);
	const linked = new Set<string>();
	const section = lines.slice(start, end).filter((line) => {
		const file = /\]\(docs\/([\w.-]+\.md)\)/.exec(line)?.[1];
		if (!file) return true;
		linked.add(file);
		return present.has(file);
	});
	const missing = [...present].filter((f) => !linked.has(f)).sort();
	const bullets = missing.map((f) => {
		const title = /^# (.+)$/m.exec(readFileSync(join(docsDir, f), "utf8"))?.[1];
		return `- [${f.replace(/\.md$/, "")}](docs/${f}): ${title ?? f}.`;
	});
	// Insert after the last bullet of the section (or right after the heading).
	let at = section.length;
	while (at > 1 && section[at - 1]?.trim() === "") at--;
	section.splice(at, 0, ...bullets);
	writeFileSync(
		readme,
		[...lines.slice(0, start), ...section, ...lines.slice(end)].join("\n"),
	);
}
