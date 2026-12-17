import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { AiService } from "../ai/ai.service.js";
import { DatabaseService } from "../database/database.module.js";

@SkipThrottle()
@Controller()
export class HealthController {
	constructor(
		private readonly ai: AiService,
		private readonly database: DatabaseService,
	) {}

	/** Liveness: the process is up and serving HTTP. Used by the Docker HEALTHCHECK. */
	@Get("healthz")
	live() {
		return { status: "ok" };
	}

	/** Readiness: dependencies are reachable. Use for load balancer / orchestrator routing. */
	@Get("readyz")
	async ready() {
		const [aiUp, database] = await Promise.all([
			this.ai.isReady(),
			this.database.status(),
		]);
		const checks: Record<string, string> = {
			aiGrpc: aiUp ? "up" : "down",
			...(database === "disabled" ? {} : { database }),
		};
		if (Object.values(checks).includes("down")) {
			throw new ServiceUnavailableException({ status: "unavailable", checks });
		}
		return { status: "ok", checks };
	}
}
