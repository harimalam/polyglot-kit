import { Module, type OnModuleInit } from "@nestjs/common";
import { ReadinessService } from "../common/readiness.js";
import { AiController } from "./ai.controller.js";
import { AiService } from "./ai.service.js";

@Module({
	controllers: [AiController],
	providers: [AiService],
	exports: [AiService],
})
export class AiModule implements OnModuleInit {
	constructor(
		private readonly ai: AiService,
		private readonly readiness: ReadinessService,
	) {}

	onModuleInit() {
		this.readiness.register("aiGrpc", async () =>
			(await this.ai.isReady()) ? "up" : "down",
		);
	}
}
