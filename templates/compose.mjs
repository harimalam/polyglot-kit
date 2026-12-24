#!/usr/bin/env node
// Joins templates/* back into one project tree: `node templates/compose.mjs <outDir>`.
// templates/<name>/app/     -> <outDir>/<target from template.json>/
// templates/<name>/root/    -> <outDir>/
// templates/<name>/modules/<module>/{app,root}/ -> the same, for one optional module
// templates/<name>/feature.json (and modules/*/feature.json) -> <outDir>/tools/kit/features.json
// A folder inside a template that has its own template.json is composed too (fastapi/ai-service).
// "include" in template.json copies a shared file into the target: { "<from this folder>": "<in target>" }.
// A template with "stack" in template.json is one choice for a slot (the API): the default one goes to
// the target, the others wait in <outDir>/stacks/ until a project picks them.
import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const out = process.argv[2];
if (!out) {
	console.error("usage: node templates/compose.mjs <outDir>");
	process.exit(1);
}
const templates = dirname(fileURLToPath(import.meta.url));
const written = new Map();

function copy(from, to) {
	if (!existsSync(from)) return;
	for (const entry of readdirSync(from, {
		recursive: true,
		withFileTypes: true,
	})) {
		if (entry.isDirectory()) continue;
		const source = join(entry.parentPath, entry.name);
		file(source, join(to, relative(from, source)));
	}
}

function file(source, dest) {
	if (written.has(dest))
		throw new Error(`${source} and ${written.get(dest)} both write ${dest}`);
	written.set(dest, source);
	cpSync(source, dest);
}

const readJson = (file) =>
	existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;

const features = new Map();
/** Folders that share a feature id each add their own paths and edits to it. */
function addFeatures(file) {
	for (const part of readJson(file) ?? []) {
		const feature = features.get(part.id) ?? {};
		for (const [key, value] of Object.entries(part)) {
			if (Array.isArray(value))
				feature[key] = [...(feature[key] ?? []), ...value];
			else if (key in feature && key !== "id")
				throw new Error(`${file}: "${part.id}" sets "${key}" a second time`);
			else feature[key] = value;
		}
		features.set(part.id, feature);
	}
}

const stacks = [];
const folders = readdirSync(templates)
	.sort()
	.flatMap((name) => {
		const dir = join(templates, name);
		if (!statSync(dir).isDirectory()) return [];
		const nested = readdirSync(dir)
			.filter((sub) => existsSync(join(dir, sub, "template.json")))
			.sort()
			.map((sub) => join(name, sub));
		return [name, ...nested];
	});
for (const name of folders) {
	const dir = join(templates, name);
	const config = readJson(join(dir, "template.json"));
	const stack = config?.stack;
	if (stack) stacks.push({ ...stack, target: config.target });
	const target =
		stack && !stack.default ? `stacks/${stack.feature}` : config?.target;
	for (const [from, to] of Object.entries(config?.include ?? {}))
		file(join(dir, from), resolve(out, target, to));
	const modules = join(dir, "modules");
	const parts = existsSync(modules)
		? readdirSync(modules)
				.sort()
				.map((m) => join(modules, m))
		: [];
	for (const part of [dir, ...parts]) {
		addFeatures(join(part, "feature.json"));
		if (!target && existsSync(join(part, "app")))
			throw new Error(`${name} has app/ but no "target" in template.json`);
		if (target) copy(join(part, "app"), resolve(out, target));
		copy(join(part, "root"), resolve(out));
	}
}

// What follows from having stacks: they exclude each other, and dropping the default moves in another.
const add = (feature, key, values) => {
	if (values.length) feature[key] = [...(feature[key] ?? []), ...values];
};
for (const slot of new Set(stacks.map((s) => s.slot))) {
	const inSlot = stacks
		.filter((s) => s.slot === slot)
		.sort(
			(a, b) => features.get(a.feature).order - features.get(b.feature).order,
		);
	const fallback = inSlot.find((s) => s.default);
	if (!fallback) throw new Error(`no default stack for "${slot}"`);
	const others = inSlot.filter((s) => s !== fallback);
	for (const stack of inSlot) {
		const feature = features.get(stack.feature);
		feature.stack = {
			slot,
			default: Boolean(stack.default),
			label: stack.label,
			hint: stack.hint,
		};
		add(
			feature,
			"excludes",
			inSlot.filter((s) => s !== stack).map((s) => s.feature),
		);
		// The slot is named after the feature it belongs to: without an API there is no API stack.
		add(feature, "requires", [slot]);
		if (stack !== fallback) add(feature, "paths", [`stacks/${stack.feature}`]);
		add(
			feature,
			"excludes",
			[...features.values()]
				.filter(
					(f) =>
						f.needsStack &&
						f.needsStack.stack !== stack.feature &&
						inSlot.some((x) => x.feature === f.needsStack.stack),
				)
				.map((f) => f.id),
		);
	}
	add(
		features.get(fallback.feature),
		"moves",
		others.map((s) => ({
			from: `stacks/${s.feature}`,
			to: s.target,
			feature: s.feature,
		})),
	);
	add(
		features.get(slot),
		"paths",
		others.map((s) => `stacks/${s.feature}`),
	);
}

const list = [...features.values()]
	.sort((a, b) => a.order - b.order)
	.map(({ order, paths = [], ...feature }) => ({ ...feature, paths }));
mkdirSync(join(out, "tools", "kit"), { recursive: true });
writeFileSync(
	join(out, "tools", "kit", "features.json"),
	`${JSON.stringify(list, null, "\t")}\n`,
);
