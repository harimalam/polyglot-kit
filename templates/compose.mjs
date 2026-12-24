#!/usr/bin/env node
// Joins templates/* back into one project tree: `node templates/compose.mjs <outDir>`.
// templates/<name>/app/     -> <outDir>/<target from template.json>/
// templates/<name>/root/    -> <outDir>/
// templates/<name>/modules/<module>/{app,root}/ -> the same, for one optional module
import { cpSync, existsSync, readdirSync, readFileSync } from "node:fs";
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
		const dest = join(to, relative(from, source));
		if (written.has(dest))
			throw new Error(`${source} and ${written.get(dest)} both write ${dest}`);
		written.set(dest, source);
		cpSync(source, dest);
	}
}

for (const name of readdirSync(templates).sort()) {
	const dir = join(templates, name);
	const config = join(dir, "template.json");
	const target = existsSync(config)
		? JSON.parse(readFileSync(config, "utf8")).target
		: undefined;
	const modules = join(dir, "modules");
	const parts = existsSync(modules)
		? readdirSync(modules).map((m) => join(modules, m))
		: [];
	for (const part of [dir, ...parts]) {
		if (!target && existsSync(join(part, "app")))
			throw new Error(`${name} has app/ but no "target" in template.json`);
		if (target) copy(join(part, "app"), resolve(out, target));
		copy(join(part, "root"), resolve(out));
	}
}
