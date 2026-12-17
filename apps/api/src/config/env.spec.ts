import { validateEnv } from "./env.js";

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

	it("fails fast with every problem named", () => {
		expect(() => validateEnv({ PORT: "abc", NODE_ENV: "staging" })).toThrow(
			/PORT[\s\S]*NODE_ENV|NODE_ENV[\s\S]*PORT/,
		);
	});
});
