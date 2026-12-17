import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module.js";
import { DatabaseModule } from "../database/database.module.js";
import { HealthController } from "./health.controller.js";

@Module({
	imports: [AiModule, DatabaseModule],
	controllers: [HealthController],
})
export class HealthModule {}
