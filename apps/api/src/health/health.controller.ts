import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { AiService } from "../ai/ai.service.js";

@Controller()
export class HealthController {
	constructor(private readonly ai: AiService) {}

	/** Liveness: the process is up and serving HTTP. Used by the Docker HEALTHCHECK. */
	@Get("healthz")
	live() {
		return { status: "ok" };
	}

	/** Readiness: dependencies are reachable. Use for load balancer / orchestrator routing. */
	@Get("readyz")
	async ready() {
		const aiGrpc = (await this.ai.isReady()) ? "up" : "down";
		if (aiGrpc === "down") {
			throw new ServiceUnavailableException({
				status: "unavailable",
				checks: { aiGrpc },
			});
		}
		return { status: "ok", checks: { aiGrpc } };
	}
}
