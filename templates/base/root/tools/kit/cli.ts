#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import {
	build,
	featuresAfterAdd,
	fetchTemplate,
	merge,
	removedFor,
	syncReadmeDocs,
	type TemplateSource,
} from "./add.ts";
import { apply, doctor, plan, stripMarkers, withoutOptIns } from "./engine.ts";
import { features, presets } from "./features.ts";

const HELP = `kit: add or remove parts of this template

  kit list                          show features and whether they are in this project
  kit init [--preset <name>]        choose what to keep (interactive, or --preset / --without a,b)
                                    GitHub Actions are left out unless you add --with github
  kit remove <feature...> [--yes]   remove features (a dry run unless --yes)
  kit add <feature...> [--yes]      bring removed features back, merging with your changes (a dry run unless --yes)
  kit doctor                        check the project is consistent
  kit env <dev|dev,prod|dev,staging,prod> [--apply]
                                    choose deployment environments (--apply sets the GitHub variable)

options: --from <path>  use a local template checkout for add
         --yes apply without asking   --force allow a dirty git tree   --no-install skip pnpm install
         --commit commit the result    --preset ${Object.keys(presets).join(" | ")}
`;

interface State {
	removed: string[];
	/** Where the project came from; `kit add` needs it to get the files back. */
	template?: TemplateSource;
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
	// Biome checks .kit.json and joins short arrays. Best effort: dependencies may not be installed yet.
	spawnSync("pnpm", ["exec", "biome", "format", "--write", ".kit.json"], {
		cwd: root,
		stdio: "ignore",
	});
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

/** The FastAPI stack's dependencies follow its modules: refresh uv.lock when they changed. */
function relockPython(root: string) {
	for (const dir of [
		join(root, "apps", "api"),
		join(root, "services", "ai-grpc"),
	])
		relock(dir);
}

function relock(dir: string) {
	if (!existsSync(join(dir, "pyproject.toml"))) return;
	const result = spawnSync("uv", ["lock"], { cwd: dir, stdio: "inherit" });
	if (result.status !== 0)
		console.warn(
			`Could not refresh ${dir}/uv.lock (is uv installed?). Run \`uv lock\` there before building the image.`,
		);
	// Removing a module leaves blank lines that Ruff's formatter would rewrite: format with the locked version.
	spawnSync("uv", ["run", "ruff", "format", "."], {
		cwd: dir,
		stdio: "inherit",
	});
}

function describe(root: string, ids: string[]) {
	const preview = plan(root, features, ids);
	const gone = new Set([...readState(root).removed, ...preview.removed]);
	const stacks = features.filter((f) => f.stack?.slot === "api");
	if (stacks.every((f) => gone.has(f.id)) && !gone.has("api"))
		throw new Error(
			`Keep one API stack: ${stacks.map((f) => f.stack?.label).join(" or ")}.`,
		);
	if (gone.has("web") && gone.has("api"))
		throw new Error(
			"Keep at least one of web or api: a project needs an app to run.",
		);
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
	const derived = features.find((f) => f.derived && todo.includes(f.id));
	if (derived)
		throw new Error(
			`"${derived.id}" is removed for you when nothing needs it: do not name it.`,
		);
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
	syncReadmeDocs(root);
	if (flags.install) {
		run(root, "pnpm", ["install", "--no-frozen-lockfile"]);
		relockPython(root);
	}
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

function addFeatures(
	root: string,
	ids: string[],
	flags: { yes: boolean; force: boolean; install: boolean; commit: boolean },
	from: string | undefined,
) {
	const state = readState(root);
	const keep = featuresAfterAdd(features, state.removed, ids);
	const nowRemoved = removedFor(features, keep);
	const adding = state.removed.filter((id) => !nowRemoved.includes(id));
	if (adding.length === 0) {
		console.log("Nothing to add: those features are already in the project.");
		return;
	}
	console.log(`Features to add: ${adding.join(", ")}`);
	const work = mkdtempSync(join(tmpdir(), "kit-add-"));
	try {
		const pristine = join(work, "pristine");
		const base = join(work, "base");
		const target = join(work, "target");
		fetchTemplate(pristine, state.template, from);
		mkdirSync(base);
		mkdirSync(target);
		build(pristine, base, features, state.removed, root);
		build(pristine, target, features, nowRemoved, root);
		if (!flags.yes) {
			// A dry run still needs a scratch copy to show what would change.
			const preview = merge(root, base, target, true);
			console.log(
				`\nWould add or update ${preview.written.length} files, merge ${preview.merged.length}, conflict in ${preview.conflicts.length}.`,
			);
			console.log("Dry run: nothing changed. Re-run with --yes to apply.");
			return;
		}
		ensureCleanTree(root, flags.force);
		const result = merge(root, base, target);
		writeState(root, { ...state, removed: nowRemoved.sort() });
		syncReadmeDocs(root);
		// README.md is never merged: drop its lines for what was swapped out (another API stack).
		const readme = join(root, "README.md");
		if (existsSync(readme))
			writeFileSync(
				readme,
				stripMarkers(readFileSync(readme, "utf8"), new Set(nowRemoved)).text,
			);
		// Conflict markers would only make the install and the linter fail without saying why.
		if (flags.install && !result.conflicts.length) {
			run(root, "pnpm", ["install", "--no-frozen-lockfile"]);
			relockPython(root);
		}
		if (!result.conflicts.length) run(root, "pnpm", ["lint:fix"]);
		console.log(
			`\nAdded: ${adding.join(", ")}. ${result.written.length} files written, ${result.deleted.length} deleted, ${result.merged.length} merged with your changes.`,
		);
		if (result.skipped.length)
			console.log(
				`Left alone (you deleted them, or they are binary):\n${result.skipped.map((f) => `  ${f}`).join("\n")}`,
			);
		if (result.conflicts.length) {
			console.log(
				`\nResolve the conflict markers (<<<<<<<) in:\n${result.conflicts.map((f) => `  ${f}`).join("\n")}\nthen run pnpm install, pnpm lint:fix and pnpm check.`,
			);
			process.exitCode = 1;
			return;
		}
		const problems = doctor(root, features, readState(root).removed);
		if (problems.length)
			throw new Error(
				`Inconsistent after adding:\n${problems.map((p) => `  ${p}`).join("\n")}`,
			);
		console.log("Next: pnpm check");
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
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
		for (const f of features) if (f.optIn) remove.add(f.id);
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

/**
 * The template carries every stack of a slot and a project keeps one: the default, or, when that one is
 * named for removal, the first other one that is not. What needs another stack goes too.
 */
function oneStackPerSlot(ids: string[]): string[] {
	const out = new Set(ids);
	const stacks = features.filter((f) => f.stack);
	for (const slot of new Set(stacks.map((f) => f.stack?.slot))) {
		const inSlot = stacks.filter((f) => f.stack?.slot === slot);
		const fallback = inSlot.find((f) => f.stack?.default);
		const keep =
			fallback && out.has(fallback.id)
				? inSlot.find((f) => !out.has(f.id))
				: fallback;
		if (keep) for (const f of inSlot) if (f !== keep) out.add(f.id);
	}
	for (const f of features)
		if (f.needsStack && out.has(f.needsStack.stack)) out.add(f.id);
	return [...out];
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
			with: { type: "string", default: "" },
			from: { type: "string" },
			template: { type: "string" },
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
	if (command === "template") {
		// `kit template owner/name@ref`: record the release this project came from (the scaffolder calls this).
		const [repo, ref] = (rest[0] ?? "").split("@");
		if (!repo || !ref) throw new Error("Use: kit template owner/name@ref");
		writeState(root, { ...readState(root), template: { repo, ref } });
		return;
	}
	if (command === "add") {
		if (rest.length === 0)
			throw new Error("Name at least one feature (see `kit list`)");
		return addFeatures(root, rest, flags, values.from);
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
		let interactive = false;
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
			interactive = true;
		} else {
			throw new Error("Not interactive: pass --preset <name> or --without a,b");
		}
		// The interactive questions already covered the opt-in features.
		if (!interactive)
			ids = withoutOptIns(
				features,
				ids,
				values.with.split(",").filter(Boolean),
			);
		ids = oneStackPerSlot(ids);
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
		if (environments && !readState(root).removed.includes("github"))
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
