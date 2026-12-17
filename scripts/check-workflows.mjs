// Self-hosted runners mount the Docker socket (root on the host). They must never run code from a pull
// request or any other event an outsider can trigger. This fails if a workflow that uses a self-hosted
// runner (directly or by calling _deploy.yml) is triggered by anything but pushes, tags, a manual start
// or workflow_call. Run via `pnpm workflows:check` (part of `pnpm check`).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = ".github/workflows";
const SAFE = new Set([
	"push",
	"workflow_dispatch",
	"workflow_call",
	"schedule",
]);
const problems = [];

/** Top-level trigger names from the `on:` block. */
function triggers(text) {
	const block = text.match(/^on:\s*\n((?:[ \t]+.*\n|\n)*)/m)?.[1] ?? "";
	return [...block.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);
}

for (const name of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
	const text = readFileSync(join(dir, name), "utf8");
	const touchesHost =
		/self-hosted/.test(text) ||
		/uses:\s*\.\/\.github\/workflows\/_deploy\.ya?ml/.test(text);
	if (!touchesHost) continue;
	const unsafe = triggers(text).filter((t) => !SAFE.has(t));
	if (unsafe.length > 0)
		problems.push(
			`${dir}/${name} reaches a self-hosted runner but is triggered by ${unsafe.join(", ")}`,
		);
}

if (problems.length > 0) {
	console.error(`workflow check failed:\n- ${problems.join("\n- ")}`);
	process.exit(1);
}
console.log(
	"workflow check passed (self-hosted runners are only reachable from trusted triggers)",
);
