import { parseOrigins, validateEnv } from "./env.js";

describe("validateEnv", () => {
	it("applies defaults for an empty environment", () => {
		expect(validateEnv({})).toMatchObject({
			NODE_ENV: "development",
			PORT: 3001,
			THROTTLE_LIMIT: 100,
		});
	});

	it("coerces numbers from strings", () => {
		expect(validateEnv({ PORT: "8080", THROTTLE_LIMIT: "5" })).toMatchObject({
			PORT: 8080,
			THROTTLE_LIMIT: 5,
		});
	});

	it("treats an empty value as unset", () => {
		expect(validateEnv({ PORT: "", LOG_LEVEL: "" })).toMatchObject({
			PORT: 3001,
			LOG_LEVEL: "log",
		});
	});

	it("fails fast with every problem named", () => {
		expect(() => validateEnv({ PORT: "abc", NODE_ENV: "staging" })).toThrow(
			/PORT[\s\S]*NODE_ENV|NODE_ENV[\s\S]*PORT/,
		);
	});
});

describe("parseOrigins", () => {
	it("joins lists, trims, drops blanks and duplicates", () => {
		expect(
			parseOrigins(
				"http://a.test, http://b.test",
				"",
				"http://a.test,tauri://localhost",
			),
		).toEqual(["http://a.test", "http://b.test", "tauri://localhost"]);
	});
});
