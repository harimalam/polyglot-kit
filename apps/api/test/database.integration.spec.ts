import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { ReadinessModule } from "../src/common/readiness.js";
import { validateEnv } from "../src/config/env.js";
import {
	DatabaseModule,
	DatabaseService,
} from "../src/database/database.module.js";

/** Runs against the real service from compose.dev.yaml. Skipped unless INTEGRATION=1 (docs/api-modules.md). */
describe.skipIf(!process.env.INTEGRATION)("database (integration)", () => {
	it("applies migrations at startup and the connection answers", async () => {
		const moduleRef = await Test.createTestingModule({
			imports: [
				ConfigModule.forRoot({
					isGlobal: true,
					ignoreEnvFile: true,
					validate: validateEnv,
				}),
				ReadinessModule,
				DatabaseModule,
			],
		}).compile();
		await moduleRef.init();
		expect(await moduleRef.get(DatabaseService).status()).toBe("up");
		await moduleRef.close();
	});
});
