import {
	cpSync,
	existsSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, relative } from "node:path";

/**
 * Feature markers are comments in source files:
 *
 *   import { AiModule } from "./ai/ai.module.js"; // kit:ai          <- this line belongs to "ai"
 *   // kit:begin ai                                                  <- a block, inclusive of both lines
 *   ...
 *   // kit:end ai
 *
 * The comment leader can be `//`, `#` or `<!--`. Removing a feature deletes its lines and blocks;
 * keeping it leaves the markers in place so it can still be removed later.
 */
const BEGIN = /(?<![:\w])(?:\/\/|#|<!--|\/\*)\s*kit:begin\s+([a-z0-9-]+)/;
const END = /(?<![:\w])(?:\/\/|#|<!--|\/\*)\s*kit:end\s+([a-z0-9-]+)/;
const LINE =
	/(?<![:\w])(?:\/\/|#|<!--|\/\*)\s*kit:(?!begin\b|end\b)([a-z0-9-]+)\b/g;

export class MarkerError extends Error {}

const PRUNABLE_YAML_KEYS = new Set([
	"volumes",
	"secrets",
	"configs",
	"services",
]);

/**
 * Removing the last entry of a Compose/Swarm `volumes:`, `secrets:` or `configs:` map leaves a
 * bare key, which is invalid. Drop keys that ended up with no children, at any depth.
 */
export function pruneEmptyYamlKeys(text: string): string {
	const lines = text.split("\n");
	const out: string[] = [];
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i] as string;
		const [, indent = "", key] = /^(\s*)([a-z]+):\s*$/.exec(line) ?? [];
		if (key && PRUNABLE_YAML_KEYS.has(key)) {
			let next = i + 1;
			while (next < lines.length && /^\s*(#.*)?$/.test(lines[next] as string))
				next++;
			const following = lines[next];
			if (following === undefined || following.search(/\S/) <= indent.length)
				continue; // no children: drop the key
		}
		out.push(line);
	}
	return out.join("\n");
}

export function stripMarkers(
	text: string,
	removed: ReadonlySet<string>,
	where = "text",
): { text: string; changed: boolean } {
	const out: string[] = [];
	const stack: { id: string; line: number }[] = [];
	let changed = false;
	const lines = text.split("\n");
	lines.forEach((line, index) => {
		const at = `${where}:${index + 1}`;
		const begin = BEGIN.exec(line);
		const end = END.exec(line);
		if (begin?.[1]) {
			const drop =
				removed.has(begin[1]) || stack.some((b) => removed.has(b.id));
			stack.push({ id: begin[1], line: index + 1 });
			if (drop) changed = true;
			else out.push(line);
			return;
		}
		if (end?.[1]) {
			const open = stack.pop();
			if (!open || open.id !== end[1]) {
				throw new MarkerError(
					`${at}: kit:end ${end[1]} does not match the open block`,
				);
			}
			if (removed.has(end[1]) || stack.some((b) => removed.has(b.id)))
				changed = true;
			else out.push(line);
			return;
		}
		if (stack.some((block) => removed.has(block.id))) {
			changed = true;
			return;
		}
		const ids = [...line.matchAll(LINE)].map((m) => m[1] as string);
		if (ids.some((id) => removed.has(id))) {
			changed = true;
			return;
		}
		out.push(line);
	});
	if (stack.length > 0) {
		const open = stack[stack.length - 1];
		throw new MarkerError(
			`${where}:${open?.line}: kit:begin ${open?.id} is never closed`,
		);
	}
	return { text: out.join("\n"), changed };
}

/** Every feature id mentioned by a marker in a text. */
export function markerIds(text: string): Set<string> {
	const ids = new Set<string>();
	for (const line of text.split("\n")) {
		const begin = BEGIN.exec(line);
		if (begin?.[1]) ids.add(begin[1]);
		for (const m of line.matchAll(LINE)) ids.add(m[1] as string);
	}
	return ids;
}

const SKIP_DIRS = new Set([
	"node_modules",
	".git",
	".next",
	".turbo",
	"dist",
	".venv",
	".expo",
	"target",
	".claude",
	".agents",
]);
const TEXT_EXT = new Set([
	".ts",
	".tsx",
	".js",
	".mjs",
	".cjs",
	".json",
	".yaml",
	".yml",
	".md",
	".toml",
	".sh",
	".py",
	".proto",
	".css",
	".example",
	".rs",
]);
const TEXT_NAMES = new Set([
	"Dockerfile",
	".gitignore",
	".dockerignore",
	".gitattributes",
]);

export function* textFiles(root: string, dir = root): Generator<string> {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		const stat = statSync(path);
		if (stat.isDirectory()) {
			// The CLI itself (its tests contain marker examples) is never scanned.
			if (
				!SKIP_DIRS.has(name) &&
				relative(root, path) !== join("tools", "kit")
			) {
				yield* textFiles(root, path);
			}
		} else if (
			name !== "pnpm-lock.yaml" &&
			name !== "uv.lock" &&
			name !== "Cargo.lock" &&
			(TEXT_EXT.has(extname(name)) || TEXT_NAMES.has(basename(name)))
		) {
			yield path;
		}
	}
}

export type JsonOp =
	| { file: string; delete: string[] }
	| { file: string; set: string[]; value: unknown }
	| { file: string; replace: string[]; from: string; to: string }
	| { file: string; drop: string[]; values: unknown[] };

export interface Feature {
	id: string;
	title: string;
	description: string;
	/** Directories and files deleted when the feature is removed (relative to the repo root). */
	paths: string[];
	/** Deleted too, but not required: they exist for one API stack only (the FastAPI module files). */
	optionalPaths?: string[];
	/** Keys deleted from, or values dropped from arrays in, JSON files. */
	json?: JsonOp[];
	/** Other features that cannot exist without this one: removed with it. */
	implies?: string[];
	/** Features this one cannot work without: removing any of them removes it. */
	requires?: string[];
	/** Removed automatically once every one of these features is removed (a shell with no shells left). */
	removedWithAll?: string[];
	/**
	 * Directories copied over another when this feature is removed, then deleted: how a stack is
	 * chosen (removing "api-nest" puts the FastAPI tree at apps/api). The feature's own `paths` are
	 * deleted first, so only what it names is replaced.
	 */
	moves?: { from: string; to: string; feature?: string }[];
	/** Off in a new project unless it is asked for (`kit init --with <id>`). */
	optIn?: boolean;
	/** Set on the choices for a slot (the API stacks): exactly one is kept. */
	stack?: { slot: string; default: boolean; label: string; hint: string };
	/** Only works with one stack of a slot. */
	needsStack?: { stack: string; message: string };
	/** Follows other features (`removedWithAll`): cannot be removed by name. */
	derived?: boolean;
	/** Features that cannot be kept together with this one: adding this one removes them. */
	excludes?: string[];
	/** Exact text substitutions in non-JSON files (a value shared by several features). Skipped if absent. */
	edits?: TextEdit[];
}

export interface TextEdit {
	file: string;
	from: string;
	to: string;
}

function getPath(
	obj: unknown,
	path: string[],
): { parent: Record<string, unknown>; key: string } | undefined {
	let cursor = obj as Record<string, unknown> | undefined;
	for (const key of path.slice(0, -1)) {
		const next = cursor?.[key];
		if (typeof next !== "object" || next === null) return undefined;
		cursor = next as Record<string, unknown>;
	}
	const key = path[path.length - 1];
	return cursor && key !== undefined ? { parent: cursor, key } : undefined;
}

export interface Plan {
	removed: string[];
	paths: string[];
	jsonFiles: string[];
	markerFiles: string[];
}

/** Resolve `implies` and describe what removing these features would touch. */
export function plan(root: string, features: Feature[], ids: string[]): Plan {
	const byId = new Map(features.map((f) => [f.id, f]));
	const removed = new Set<string>();
	const visit = (id: string) => {
		const feature = byId.get(id);
		if (!feature) throw new Error(`Unknown feature "${id}"`);
		if (removed.has(id)) return;
		removed.add(id);
		for (const dep of feature.implies ?? []) visit(dep);
	};
	ids.forEach(visit);
	for (let grew = true; grew; ) {
		grew = false;
		for (const feature of features) {
			const needs = feature.removedWithAll;
			if (
				!removed.has(feature.id) &&
				((needs?.length && needs.every((id) => removed.has(id))) ||
					feature.requires?.some((id) => removed.has(id)))
			) {
				visit(feature.id);
				grew = true;
			}
		}
	}
	const chosen = [...removed].map((id) => byId.get(id) as Feature);
	const markerFiles: string[] = [];
	for (const file of textFiles(root)) {
		let text: string;
		try {
			text = readFileSync(file, "utf8");
		} catch {
			continue;
		}
		const present = markerIds(text);
		if ([...removed].some((id) => present.has(id)))
			markerFiles.push(relative(root, file));
	}
	return {
		removed: [...removed],
		paths: chosen
			.flatMap((f) => [...f.paths, ...(f.optionalPaths ?? [])])
			.filter((p) => existsSync(join(root, p))),
		jsonFiles: [
			...new Set(chosen.flatMap((f) => (f.json ?? []).map((op) => op.file))),
		],
		markerFiles,
	};
}

/** Deletes a path and the folders it leaves empty (services/ without its last service). */
function remove(root: string, path: string) {
	rmSync(join(root, path), { recursive: true, force: true });
	for (let dir = dirname(path); dir !== "."; dir = dirname(dir)) {
		const full = join(root, dir);
		if (existsSync(full) && readdirSync(full).length > 0) return;
		rmSync(full, { recursive: true, force: true });
	}
}

export function apply(root: string, features: Feature[], ids: string[]): Plan {
	const result = plan(root, features, ids);
	const removed = new Set(result.removed);
	const chosen = features.filter((f) => removed.has(f.id));
	// A stack switch first: its own files go, the replacement tree takes their place, and nothing
	// below deletes that feature's paths again (they now hold the new stack).
	const switching = chosen.filter((f) => f.moves?.length);
	for (const feature of switching) {
		for (const path of feature.paths)
			rmSync(join(root, path), { recursive: true, force: true });
		for (const move of feature.moves ?? []) {
			// With several alternatives, only the one being kept moves in; the rest are deleted below.
			if (move.feature && removed.has(move.feature)) continue;
			if (!existsSync(join(root, move.from))) continue;
			cpSync(join(root, move.from), join(root, move.to), {
				recursive: true,
				force: true,
			});
			remove(root, move.from);
		}
	}
	for (const path of chosen
		.filter((f) => !switching.includes(f))
		.flatMap((f) => [...f.paths, ...(f.optionalPaths ?? [])])) {
		remove(root, path);
	}
	for (const op of chosen.flatMap((f) => f.json ?? [])) {
		const file = join(root, op.file);
		if (!existsSync(file)) continue;
		const data = JSON.parse(readFileSync(file, "utf8"));
		if ("delete" in op) {
			const hit = getPath(data, op.delete);
			if (hit) delete hit.parent[hit.key];
		} else if ("replace" in op) {
			const hit = getPath(data, op.replace);
			const current = hit?.parent[hit.key];
			if (hit && typeof current === "string") {
				hit.parent[hit.key] = current.replace(op.from, op.to);
			}
		} else if ("set" in op) {
			const hit = getPath(data, op.set);
			if (hit) hit.parent[hit.key] = op.value;
		} else {
			const hit = getPath(data, op.drop);
			const list = hit?.parent[hit.key];
			if (hit && Array.isArray(list)) {
				hit.parent[hit.key] = list.filter(
					(v) =>
						!op.values.some((x) => JSON.stringify(x) === JSON.stringify(v)),
				);
			}
		}
		writeFileSync(file, `${JSON.stringify(data, null, "\t")}\n`);
	}
	for (const edit of chosen.flatMap((f) => f.edits ?? [])) {
		const file = join(root, edit.file);
		if (!existsSync(file)) continue;
		const text = readFileSync(file, "utf8");
		if (text.includes(edit.from))
			writeFileSync(file, text.replaceAll(edit.from, edit.to));
	}
	for (const file of textFiles(root)) {
		const original = readFileSync(file, "utf8");
		const { text, changed } = stripMarkers(
			original,
			removed,
			relative(root, file),
		);
		if (!changed) continue;
		const yaml = file.endsWith(".yaml") || file.endsWith(".yml");
		// Removed blocks leave runs of blank lines behind; formatters tidy the other file types.
		const tidy = file.endsWith(".env.example")
			? text.replace(/\n{3,}/g, "\n\n")
			: text;
		writeFileSync(file, yaml ? pruneEmptyYamlKeys(tidy) : tidy);
	}
	return result;
}

/** Problems that would leave a project inconsistent. Empty means healthy. */
export function doctor(
	root: string,
	features: Feature[],
	removedIds: string[],
): string[] {
	const problems: string[] = [];
	const removed = new Set(removedIds);
	const known = new Set(features.map((f) => f.id));
	// A stack switch rewrites its destination and consumes its source, so neither is a fault.
	const moves = features
		.filter((f) => removed.has(f.id))
		.flatMap((f) => f.moves ?? [])
		.filter((m) => !m.feature || !removed.has(m.feature));
	const switching = new Set(
		features
			.filter((f) => removed.has(f.id) && f.moves?.length)
			.map((f) => f.id),
	);
	for (const feature of features) {
		for (const path of feature.paths) {
			const present = existsSync(join(root, path));
			if (moves.some((m) => m.from === path)) continue;
			if (switching.has(feature.id)) continue;
			if (removed.has(feature.id) && present)
				problems.push(
					`${path} should be gone (feature "${feature.id}" was removed)`,
				);
			const underRemoved = features.some(
				(other) =>
					removed.has(other.id) &&
					other.paths.some((p) => path === p || path.startsWith(`${p}/`)),
			);
			if (!removed.has(feature.id) && !present && !underRemoved)
				problems.push(
					`${path} is missing but feature "${feature.id}" is still enabled`,
				);
		}
	}
	for (const file of textFiles(root)) {
		const text = readFileSync(file, "utf8");
		try {
			stripMarkers(text, new Set(), relative(root, file));
		} catch (error) {
			problems.push(String((error as Error).message));
			continue;
		}
		for (const id of markerIds(text)) {
			if (!known.has(id))
				problems.push(
					`${relative(root, file)}: marker for unknown feature "${id}"`,
				);
			else if (removed.has(id))
				problems.push(
					`${relative(root, file)}: still mentions removed feature "${id}"`,
				);
		}
	}
	return problems;
}

/** What a new project removes: `ids`, plus every opt-in feature that was not asked for. */
export function withoutOptIns(
	features: Feature[],
	ids: string[],
	asked: string[],
): string[] {
	for (const id of asked)
		if (!features.some((f) => f.id === id))
			throw new Error(`Unknown feature "${id}"`);
	const optIns = features.filter((f) => f.optIn).map((f) => f.id);
	return [...new Set([...ids, ...optIns])].filter((id) => !asked.includes(id));
}
