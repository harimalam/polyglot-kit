import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { ReadinessService } from "../common/readiness.js";

@SkipThrottle()
@Controller()
export class HealthController {
	constructor(private readonly readiness: ReadinessService) {}

	/** Liveness: the process is up and serving HTTP. Used by the Docker HEALTHCHECK. */
	@Get("healthz")
	live() {
		return { status: "ok" };
	}

	/** Readiness: every registered dependency is reachable. Use for load balancer routing. */
	@Get("readyz")
	async ready() {
		const checks = await this.readiness.run();
		if (Object.values(checks).includes("down")) {
			throw new ServiceUnavailableException({ status: "unavailable", checks });
		}
		return { status: "ok", checks };
	}
}
