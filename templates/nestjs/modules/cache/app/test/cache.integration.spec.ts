import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { CacheModule, CacheService } from "../src/cache/cache.module.js";
import { ReadinessModule } from "../src/common/readiness.js";
import { validateEnv } from "../src/config/env.js";

/** Runs against the real service from compose.dev.yaml. Skipped unless INTEGRATION=1 (docs/api-modules.md). */
describe.skipIf(!process.env.INTEGRATION)("cache (integration)", () => {
	it("stores JSON with a TTL and serves it back", async () => {
		const moduleRef = await Test.createTestingModule({
			imports: [
				ConfigModule.forRoot({
					isGlobal: true,
					ignoreEnvFile: true,
					validate: validateEnv,
				}),
				ReadinessModule,
				CacheModule,
			],
		}).compile();
		await moduleRef.init();
		const cache = moduleRef.get(CacheService);
		expect(cache.enabled).toBe(true);
		await cache.set("it:user", { name: "Ada" }, 30);
		expect(await cache.get("it:user")).toEqual({ name: "Ada" });
		await cache.del("it:user");
		expect(await cache.get("it:user")).toBeUndefined();
		expect(await cache.status()).toBe("up");
		await moduleRef.close();
	});
});
