#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { apply, doctor, plan } from "./engine.ts";
import { features, presets } from "./features.ts";

const HELP = `kit: add or remove parts of this template

  kit list                          show features and whether they are in this project
  kit init [--preset <name>]        choose what to keep (interactive, or --preset / --without a,b)
  kit remove <feature...> [--yes]   remove features (a dry run unless --yes)
  kit doctor                        check the project is consistent
  kit env <dev|dev,prod|dev,staging,prod> [--apply]
                                    choose deployment environments (--apply sets the GitHub variable)

options: --yes apply without asking   --force allow a dirty git tree   --no-install skip pnpm install
         --commit commit the result    --preset ${Object.keys(presets).join(" | ")}
`;

interface State {
	removed: string[];
	environments?: string;
}

function repoRoot(): string {
	let dir = process.cwd();
	for (;;) {
		if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
		const up = dirname(dir);
		if (up === dir)
			throw new Error(
				"Run this inside the template (no pnpm-workspace.yaml found)",
			);
		dir = up;
	}
}

const stateFile = (root: string) => join(root, ".kit.json");
function readState(root: string): State {
	return existsSync(stateFile(root))
		? (JSON.parse(readFileSync(stateFile(root), "utf8")) as State)
		: { removed: [] };
}
function writeState(root: string, state: State) {
	writeFileSync(stateFile(root), `${JSON.stringify(state, null, "\t")}\n`);
}

function git(root: string, ...args: string[]): string | undefined {
	try {
		return execFileSync("git", args, {
			cwd: root,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		});
	} catch {
		return undefined;
	}
}

function ensureCleanTree(root: string, force: boolean) {
	const status = git(root, "status", "--porcelain");
	if (status === undefined || force) return; // not a git repo, or the user accepts the risk
	if (status.trim() !== "") {
		throw new Error(
			"The git tree has uncommitted changes. Commit or stash them first (or pass --force), so the removal is one reviewable diff.",
		);
	}
}

function run(root: string, cmd: string, args: string[]) {
	const result = spawnSync(cmd, args, { cwd: root, stdio: "inherit" });
	if (result.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed`);
}

function describe(root: string, ids: string[]) {
	const preview = plan(root, features, ids);
	console.log(`Features to remove: ${preview.removed.join(", ")}`);
	if (preview.paths.length)
		console.log(`Delete:\n${preview.paths.map((p) => `  ${p}`).join("\n")}`);
	if (preview.jsonFiles.length)
		console.log(
			`Edit JSON:\n${preview.jsonFiles.map((p) => `  ${p}`).join("\n")}`,
		);
	if (preview.markerFiles.length)
		console.log(
			`Strip feature code from ${preview.markerFiles.length} files:\n${preview.markerFiles.map((p) => `  ${p}`).join("\n")}`,
		);
	return preview;
}

function removeFeatures(
	root: string,
	ids: string[],
	flags: { yes: boolean; force: boolean; install: boolean; commit: boolean },
) {
	const state = readState(root);
	const already = new Set(state.removed);
	const todo = ids.filter((id) => !already.has(id));
	if (todo.length === 0) {
		console.log("Nothing to remove: those features are already gone.");
		return;
	}
	const preview = describe(root, todo);
	if (!flags.yes) {
		console.log("\nDry run: nothing changed. Re-run with --yes to apply.");
		return;
	}
	ensureCleanTree(root, flags.force);
	apply(root, features, todo);
	writeState(root, {
		...state,
		removed: [...new Set([...state.removed, ...preview.removed])].sort(),
	});
	if (flags.install) run(root, "pnpm", ["install", "--no-frozen-lockfile"]);
	run(root, "pnpm", ["lint:fix"]);
	const problems = doctor(root, features, readState(root).removed);
	if (problems.length)
		throw new Error(
			`Inconsistent after removal:\n${problems.map((p) => `  ${p}`).join("\n")}`,
		);
	if (flags.commit && git(root, "rev-parse", "--git-dir") !== undefined) {
		run(root, "git", ["add", "-A"]);
		run(root, "git", [
			"commit",
			"-m",
			`chore: remove ${preview.removed.join(", ")} via kit`,
		]);
	}
	console.log(`\nRemoved: ${preview.removed.join(", ")}. Next: pnpm check`);
}

async function chooseInteractively(): Promise<string[]> {
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	try {
		const names = Object.keys(presets);
		console.log("Presets:");
		for (const [i, n] of names.entries()) {
			console.log(`  ${i + 1}. ${n}: ${presets[n]?.description}`);
		}
		const pick = Number(
			(await rl.question(
				`Choose 1-${names.length} [${names.indexOf("solo") + 1}]: `,
			)) || names.indexOf("solo") + 1,
		);
		const preset = presets[names[pick - 1] ?? "solo"];
		if (!preset) throw new Error("Not a valid choice");
		const remove = new Set(preset.remove);
		console.log(
			"\nFeatures (Enter keeps the preset's choice, y keeps, n removes):",
		);
		for (const feature of features) {
			const keep = !remove.has(feature.id);
			const answer = (
				await rl.question(
					`  ${feature.id.padEnd(9)} ${feature.description}\n    keep? [${keep ? "Y/n" : "y/N"}] `,
				)
			)
				.trim()
				.toLowerCase();
			if (answer === "y") remove.delete(feature.id);
			else if (answer === "n") remove.add(feature.id);
		}
		return [...remove];
	} finally {
		rl.close();
	}
}

async function main() {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			yes: { type: "boolean", default: false },
			force: { type: "boolean", default: false },
			"no-install": { type: "boolean", default: false },
			commit: { type: "boolean", default: false },
			apply: { type: "boolean", default: false },
			preset: { type: "string" },
			without: { type: "string" },
			help: { type: "boolean", short: "h", default: false },
		},
	});
	const [command, ...rest] = positionals;
	if (values.help || !command) return void console.log(HELP);
	const root = repoRoot();
	const flags = {
		yes: values.yes,
		force: values.force,
		install: !values["no-install"],
		commit: values.commit,
	};

	if (command === "list") {
		const removed = new Set(readState(root).removed);
		for (const f of features)
			console.log(
				`${removed.has(f.id) ? "removed" : "enabled"}  ${f.id.padEnd(9)} ${f.title}: ${f.description}`,
			);
		return;
	}
	if (command === "doctor") {
		const problems = doctor(root, features, readState(root).removed);
		if (problems.length) {
			console.error(problems.map((p) => `problem: ${p}`).join("\n"));
			process.exit(1);
		}
		return void console.log("ok: the project is consistent");
	}
	if (command === "remove") {
		if (rest.length === 0)
			throw new Error("Name at least one feature (see `kit list`)");
		return removeFeatures(root, rest, flags);
	}
	if (command === "init") {
		let ids: string[];
		let presetEnvironments: string | undefined;
		if (values.preset) {
			const preset = presets[values.preset];
			if (!preset)
				throw new Error(
					`Unknown preset "${values.preset}" (${Object.keys(presets).join(", ")})`,
				);
			ids = preset.remove;
			presetEnvironments = preset.environments;
		} else if (values.without !== undefined) {
			ids = values.without.split(",").filter(Boolean);
		} else if (process.stdin.isTTY) {
			ids = await chooseInteractively();
		} else {
			throw new Error("Not interactive: pass --preset <name> or --without a,b");
		}
		removeFeatures(root, ids, {
			...flags,
			yes:
				flags.yes ||
				Boolean(
					process.stdin.isTTY &&
						values.preset === undefined &&
						values.without === undefined,
				),
		});
		// Written after the removal: the clean-tree check must not see our own state file.
		if (presetEnvironments)
			writeState(root, {
				...readState(root),
				environments: presetEnvironments,
			});
		const environments = readState(root).environments;
		if (environments)
			console.log(
				`Suggested environments: ${environments}   (kit env ${environments} --apply)`,
			);
		if (values.preset === "hackathon")
			console.log(
				"Fastest deploy for this preset: one VM, no tags. See docs/hackathon.md (pnpm bootstrap <user@host> --email <you>).",
			);
		return;
	}
	if (command === "env") {
		const value = rest[0] ?? "";
		const valid = ["dev", "dev,prod", "dev,staging,prod"];
		if (!valid.includes(value))
			throw new Error(`Use one of: ${valid.join(" | ")}`);
		writeState(root, { ...readState(root), environments: value });
		// Biome checks .kit.json, and JSON.stringify spreads arrays over lines.
		run(root, "pnpm", ["exec", "biome", "format", "--write", ".kit.json"]);
		if (values.apply)
			run(root, "gh", ["variable", "set", "ENVIRONMENTS", "--body", value]);
		else
			console.log(
				`Saved. To set it on GitHub: gh variable set ENVIRONMENTS --body ${value}`,
			);
		return;
	}
	console.error(`Unknown command "${command}"\n`);
	console.log(HELP);
	process.exit(1);
}

main().catch((error: Error) => {
	console.error(`kit: ${error.message}`);
	process.exit(1);
});
