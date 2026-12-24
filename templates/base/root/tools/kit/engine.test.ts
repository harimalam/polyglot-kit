import assert from "node:assert/strict";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	apply,
	doctor,
	type Feature,
	MarkerError,
	plan,
	pruneEmptyYamlKeys,
	stripMarkers,
} from "./engine.ts";

const none = new Set<string>();

test("a line marker removes only that line", () => {
	const src = 'import a from "a";\nimport b from "b"; // kit:ai\nuse(a);';
	assert.equal(
		stripMarkers(src, new Set(["ai"])).text,
		'import a from "a";\nuse(a);',
	);
	assert.equal(stripMarkers(src, none).text, src);
});

test("a block is removed inclusive of its markers, others are kept intact", () => {
	const src = [
		"x",
		"// kit:begin ai",
		"a",
		"// kit:begin mail",
		"b",
		"// kit:end mail",
		"// kit:end ai",
		"y",
	].join("\n");
	assert.equal(stripMarkers(src, new Set(["ai"])).text, "x\ny");
	assert.equal(
		stripMarkers(src, new Set(["mail"])).text,
		["x", "// kit:begin ai", "a", "// kit:end ai", "y"].join("\n"),
	);
});

test("works with # and <!-- comment leaders", () => {
	assert.equal(
		stripMarkers("a: 1\nb: 2 # kit:ai\n", new Set(["ai"])).text,
		"a: 1\n",
	);
	assert.equal(
		stripMarkers(
			"x\n<!-- kit:begin ai -->\nd\n<!-- kit:end ai -->\n",
			new Set(["ai"]),
		).text,
		"x\n",
	);
});

test("unbalanced markers are an error naming the line", () => {
	assert.throws(
		() => stripMarkers("// kit:begin ai\nx", none, "f.ts"),
		(e) => e instanceof MarkerError && /f\.ts:1/.test(e.message),
	);
	assert.throws(() => stripMarkers("// kit:end ai", none), MarkerError);
	assert.throws(
		() => stripMarkers("// kit:begin ai\n// kit:end mail", none),
		MarkerError,
	);
});

test("prose that merely contains the word kit is untouched", () => {
	const src = "the kit: a template\nsee https://x/kit:ai-ish";
	assert.equal(stripMarkers(src, new Set(["ai"])).text, src);
});

function fixture() {
	const root = mkdtempSync(join(tmpdir(), "kit-engine-"));
	mkdirSync(join(root, "svc"));
	writeFileSync(join(root, "svc", "a.txt"), "x");
	writeFileSync(
		join(root, "package.json"),
		JSON.stringify({ scripts: { keep: "1", gone: "2" }, list: ["a", "b"] }),
	);
	writeFileSync(
		join(root, "app.ts"),
		'import "./svc"; // kit:svc\nconsole.log(1);\n',
	);
	return root;
}
const features: Feature[] = [
	{
		id: "svc",
		title: "svc",
		description: "",
		paths: ["svc"],
		json: [
			{ file: "package.json", delete: ["scripts", "gone"] },
			{ file: "package.json", drop: ["list"], values: ["b"] },
		],
		implies: ["child"],
	},
	{ id: "child", title: "child", description: "", paths: [] },
];

test("apply deletes paths, edits JSON and strips markers, following implies", () => {
	const root = fixture();
	const preview = plan(root, features, ["svc"]);
	assert.deepEqual(preview.removed.sort(), ["child", "svc"]);
	assert.deepEqual(preview.paths, ["svc"]);
	assert.ok(existsSync(join(root, "svc")), "plan must not change anything");
	apply(root, features, ["svc"]);
	assert.ok(!existsSync(join(root, "svc")));
	assert.deepEqual(
		JSON.parse(readFileSync(join(root, "package.json"), "utf8")),
		{ scripts: { keep: "1" }, list: ["a"] },
	);
	assert.equal(readFileSync(join(root, "app.ts"), "utf8"), "console.log(1);\n");
});

test("doctor reports leftovers and missing paths", () => {
	const root = fixture();
	assert.deepEqual(doctor(root, features, []), []);
	assert.match(
		doctor(root, features, ["svc"]).join("\n"),
		/svc should be gone/,
	);
	apply(root, features, ["svc"]);
	assert.deepEqual(doctor(root, features, ["svc", "child"]), []);
	assert.match(doctor(root, features, []).join("\n"), /svc is missing/);
});

test("empty top-level volumes/secrets keys are pruned, populated ones kept", () => {
	const yaml =
		"services:\n  a:\n    image: x\n\nvolumes:\n\nsecrets:\n  s:\n    external: true\n\nconfigs:\n";
	assert.equal(
		pruneEmptyYamlKeys(yaml),
		"services:\n  a:\n    image: x\n\n\nsecrets:\n  s:\n    external: true\n\n",
	);
	assert.equal(
		pruneEmptyYamlKeys("networks:\n  default:\n"),
		"networks:\n  default:\n",
	);
});

test("text edits trim a shared value, and a feature goes once all its options are removed", () => {
	const root = mkdtempSync(join(tmpdir(), "kit-edits-"));
	writeFileSync(join(root, "env.txt"), "ORIGINS=a://x,b://y,c://z\n");
	const set: Feature[] = [
		{
			id: "shell",
			title: "Shell",
			description: "",
			paths: [],
			removedWithAll: ["a", "b"],
		},
		{
			id: "a",
			title: "A",
			description: "",
			paths: [],
			edits: [{ file: "env.txt", from: "a://x,", to: "" }],
		},
		{
			id: "b",
			title: "B",
			description: "",
			paths: [],
			edits: [{ file: "env.txt", from: "b://y,", to: "" }],
		},
	];
	assert.deepEqual(plan(root, set, ["a"]).removed, ["a"]);
	assert.deepEqual(plan(root, set, ["a", "b"]).removed.sort(), [
		"a",
		"b",
		"shell",
	]);
	apply(root, set, ["a"]);
	assert.equal(
		readFileSync(join(root, "env.txt"), "utf8"),
		"ORIGINS=b://y,c://z\n",
	);
	apply(root, set, ["b"]); // a missing needle is skipped, not an error
	assert.equal(readFileSync(join(root, "env.txt"), "utf8"), "ORIGINS=c://z\n");
});

test("removing a stack puts the other tree in its place; shared files stay", () => {
	const root = mkdtempSync(join(tmpdir(), "kit-stack-"));
	const put = (file: string, text: string) => {
		mkdirSync(join(root, file, ".."), { recursive: true });
		writeFileSync(join(root, file), text);
	};
	put("apps/api/package.json", "nest");
	put("apps/api/stack.yaml", "shared");
	put("stacks/api-fastapi/pyproject.toml", "fastapi");
	put("stacks/api-fastapi/package.json", "python wrapper");
	const stacks: Feature[] = [
		{
			id: "api-nest",
			title: "",
			description: "",
			paths: ["apps/api/package.json"],
			moves: [{ from: "stacks/api-fastapi", to: "apps/api" }],
			excludes: ["api-fastapi"],
		},
		{
			id: "api-fastapi",
			title: "",
			description: "",
			paths: ["stacks/api-fastapi"],
			excludes: ["api-nest"],
		},
	];
	apply(root, stacks, ["api-nest"]);
	assert.equal(
		readFileSync(join(root, "apps/api/package.json"), "utf8"),
		"python wrapper",
	);
	assert.equal(
		readFileSync(join(root, "apps/api/pyproject.toml"), "utf8"),
		"fastapi",
	);
	assert.equal(
		readFileSync(join(root, "apps/api/stack.yaml"), "utf8"),
		"shared",
	);
	assert.ok(!existsSync(join(root, "stacks/api-fastapi")));
	assert.deepEqual(doctor(root, stacks, ["api-nest"]), []);
});
