import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { databaseUrl, readSecret, validateEnv } from "./env.js";

describe("validateEnv", () => {
	it("applies defaults for an empty environment", () => {
		const env = validateEnv({});
		expect(env).toMatchObject({
			NODE_ENV: "development",
			PORT: 3001,
			THROTTLE_LIMIT: 100,
			DB_PORT: 5432,
			DB_MIGRATE_ON_START: true,
		});
		expect(env.DB_HOST).toBeUndefined();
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

describe("databaseUrl", () => {
	it("is undefined without DB_HOST", () => {
		expect(databaseUrl(validateEnv({}))).toBeUndefined();
	});

	it("builds a URL and encodes special characters in the password", () => {
		const env = validateEnv({ DB_HOST: "db", DB_PASSWORD: "p@ss/word" });
		expect(databaseUrl(env)).toBe("postgres://kit:p%40ss%2Fword@db:5432/api");
	});

	it("prefers the secret file over the plain variable", () => {
		const dir = mkdtempSync(join(tmpdir(), "kit-secret-"));
		const file = join(dir, "pw");
		writeFileSync(file, "from-file\n");
		expect(readSecret("from-env", file)).toBe("from-file");
		expect(
			databaseUrl(
				validateEnv({
					DB_HOST: "db",
					DB_PASSWORD: "from-env",
					DB_PASSWORD_FILE: file,
				}),
			),
		).toBe("postgres://kit:from-file@db:5432/api");
	});
});
