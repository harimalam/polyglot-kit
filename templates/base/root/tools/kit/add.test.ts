import assert from "node:assert/strict";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { featuresAfterAdd, merge, removedFor } from "./add.ts";
import { plan } from "./engine.ts";
import { features } from "./features.ts";

// What a NestJS project has removed: every other API stack, however many there are.
const unused = features
	.filter((f) => f.stack && !f.stack.default)
	.map((f) => f.id);

test("adding a desktop shell also brings desktop, but not the other shell", () => {
	const keep = featuresAfterAdd(
		features,
		["desktop", "tauri", "electron", ...unused],
		["tauri"],
	);
	assert.ok(keep.includes("desktop") && keep.includes("tauri"));
	assert.ok(!keep.includes("electron"));
});

test("adding desktop alone brings both shells", () => {
	const keep = featuresAfterAdd(
		features,
		["desktop", "tauri", "electron", ...unused],
		["desktop"],
	);
	assert.ok(keep.includes("tauri") && keep.includes("electron"));
});

test("adding a module brings its bundled service; adding only the service brings the module", () => {
	const gone = ["database", "database-host", ...unused];
	const whole = featuresAfterAdd(features, gone, ["database"]);
	assert.ok(whole.includes("database") && whole.includes("database-host"));
	const part = featuresAfterAdd(features, gone, ["database-host"]);
	assert.ok(part.includes("database") && part.includes("database-host"));
});

test("an unknown feature is rejected, and removedFor is the complement", () => {
	assert.throws(
		() => featuresAfterAdd(features, [], ["nope"]),
		/Unknown feature/,
	);
	const all = features.map((f) => f.id);
	assert.deepEqual(removedFor(features, all), []);
	assert.deepEqual(removedFor(features, []).sort(), [...all].sort());
});

function tree(files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), "kit-test-"));
	for (const [name, text] of Object.entries(files)) {
		mkdirSync(join(dir, name, ".."), { recursive: true });
		writeFileSync(join(dir, name), text);
	}
	return dir;
}

test("merge: untouched files are replaced, your edits are merged, clashes get markers", () => {
	const base = tree({
		"a.txt": "one\ntwo\nthree\n",
		"b.txt": "x\n",
		"c.txt": "keep\n",
	});
	const target = tree({
		"a.txt": "one\ntwo\nthree\nfeature\n",
		"b.txt": "y\n",
		"c.txt": "keep\n",
		"new.txt": "n\n",
	});
	chmodSync(join(target, "new.txt"), 0o755);
	const project = tree({
		"a.txt": "mine\ntwo\nthree\n",
		"b.txt": "x\n",
		"c.txt": "keep\n",
	});
	try {
		const r = merge(project, base, target);
		assert.equal(
			readFileSync(join(project, "a.txt"), "utf8"),
			"mine\ntwo\nthree\nfeature\n",
		);
		assert.equal(readFileSync(join(project, "b.txt"), "utf8"), "y\n");
		assert.equal(readFileSync(join(project, "new.txt"), "utf8"), "n\n");
		assert.ok(
			statSync(join(project, "new.txt")).mode & 0o100,
			"stays executable",
		);
		assert.deepEqual(r.merged, ["a.txt"]);
		assert.deepEqual(r.conflicts, []);

		writeFileSync(join(project, "b.txt"), "z\n"); // you changed the line the template changed
		const again = merge(project, base, target);
		assert.deepEqual(again.conflicts, ["b.txt"]);
		assert.match(readFileSync(join(project, "b.txt"), "utf8"), /<<<<<<</);
	} finally {
		for (const d of [base, target, project])
			rmSync(d, { recursive: true, force: true });
	}
});

test("adding one API stack removes the other", () => {
	const stacks = [
		{
			id: "api-nest",
			title: "",
			description: "",
			paths: [],
			excludes: ["api-fastapi"],
		},
		{
			id: "api-fastapi",
			title: "",
			description: "",
			paths: [],
			excludes: ["api-nest"],
		},
	];
	const keep = featuresAfterAdd(stacks, ["api-nest"], ["api-nest"]);
	assert.deepEqual(keep.sort(), ["api-nest"]);
	assert.deepEqual(featuresAfterAdd(stacks, ["api-fastapi"], ["api-fastapi"]), [
		"api-fastapi",
	]);
});

test("adding `ai` to a FastAPI project does not bring back the NestJS AI service", () => {
	const mk = (id: string, extra = {}) => ({
		id,
		title: "",
		description: "",
		paths: [],
		...extra,
	});
	const stack = { slot: "api", default: false, label: "", hint: "" };
	const all = [
		mk("ai", { implies: ["ai-service"] }),
		mk("ai-service", {
			needsStack: {
				stack: "api-nest",
				message: "The AI service is the NestJS API's backend.",
			},
		}),
		mk("api-nest", { stack }),
		mk("api-fastapi", { stack, excludes: ["ai-service"] }),
	];
	const keep = featuresAfterAdd(all, ["ai", "ai-service", "api-nest"], ["ai"]);
	assert.deepEqual(keep.sort(), ["ai", "api-fastapi"]);
	assert.throws(
		() =>
			featuresAfterAdd(all, ["ai", "ai-service", "api-nest"], ["ai-service"]),
		/NestJS API's backend/,
	);
});

test("generated gRPC stubs do not keep a removed service's folder, other files do", () => {
	const base = tree({ "services/ai/app.py": "a\n" });
	const target = tree({ "keep.txt": "k\n" });
	const stubs = "services/ai/src/generated";
	const clean = tree({
		"services/ai/app.py": "a\n",
		[`${stubs}/__init__.py`]: "",
		[`${stubs}/ai_pb2_grpc.py`]: "x\n",
	});
	const mine = tree({
		"services/ai/app.py": "a\n",
		[`${stubs}/notes.py`]: "mine\n",
	});
	try {
		merge(clean, base, target);
		assert.ok(!existsSync(join(clean, "services")));
		merge(mine, base, target);
		assert.ok(existsSync(join(mine, stubs, "notes.py")));
	} finally {
		for (const d of [base, target, clean, mine])
			rmSync(d, { recursive: true, force: true });
	}
});

test("a feature goes with what it requires, and adding it brings that back", () => {
	const gone = removedFor(
		features,
		featuresAfterAdd(features, ["auth", "auth-host", "users", ...unused], []),
	);
	assert.ok(gone.includes("users"));
	const back = featuresAfterAdd(
		features,
		["auth", "auth-host", "users", ...unused],
		["users"],
	);
	assert.ok(back.includes("users") && back.includes("auth"));
});

test("removing the API removes its stack, and adding it back brings the default one", () => {
	const webOnly = plan(mkdtempSync(join(tmpdir(), "kit-")), features, [
		"api",
	]).removed;
	assert.ok(webOnly.includes("api-nest") && webOnly.includes("api-fastapi"));
	const back = featuresAfterAdd(features, webOnly, ["api"]);
	assert.ok(back.includes("api-nest") && !back.includes("api-fastapi"));
	const python = featuresAfterAdd(features, webOnly, ["api-fastapi"]);
	assert.ok(python.includes("api") && !python.includes("api-nest"));
});
