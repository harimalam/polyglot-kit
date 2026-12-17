import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { AiService } from "../ai/ai.service.js";
import { CacheService } from "../cache/cache.module.js";
import { DatabaseService } from "../database/database.module.js";

@SkipThrottle()
@Controller()
export class HealthController {
	constructor(
		private readonly ai: AiService,
		private readonly database: DatabaseService,
		private readonly cache: CacheService,
	) {}

	/** Liveness: the process is up and serving HTTP. Used by the Docker HEALTHCHECK. */
	@Get("healthz")
	live() {
		return { status: "ok" };
	}

	/** Readiness: dependencies are reachable. Use for load balancer / orchestrator routing. */
	@Get("readyz")
	async ready() {
		const [aiUp, database, cache] = await Promise.all([
			this.ai.isReady(),
			this.database.status(),
			this.cache.status(),
		]);
		const checks: Record<string, string> = {
			aiGrpc: aiUp ? "up" : "down",
			...(database === "disabled" ? {} : { database }),
			...(cache === "disabled" ? {} : { cache }),
		};
		if (Object.values(checks).includes("down")) {
			throw new ServiceUnavailableException({ status: "unavailable", checks });
		}
		return { status: "ok", checks };
	}
}
