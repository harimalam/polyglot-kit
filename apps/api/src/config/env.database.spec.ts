import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { databaseUrl, readSecret, validateEnv } from "./env.js";

describe("database settings", () => {
	it("defaults to no database", () => {
		const env = validateEnv({});
		expect(env).toMatchObject({ DB_PORT: 5432, DB_MIGRATE_ON_START: true });
		expect(env.DB_HOST).toBeUndefined();
		expect(databaseUrl(env)).toBeUndefined();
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
