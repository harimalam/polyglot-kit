import {
	type GenerateRequest,
	GenerateRequestSchema,
	type GenerateStreamRequest,
	GenerateStreamRequestSchema,
} from "@kit/contracts";
import {
	Body,
	Controller,
	Header,
	HttpCode,
	Post,
	StandardSchemaValidationPipe,
	UseGuards, // kit:auth
	UsePipes,
} from "@nestjs/common";
import { PaidRouteGuard } from "../auth/auth.module.js"; // kit:auth
import { AiService } from "./ai.service.js";

@Controller("ai")
@UseGuards(PaidRouteGuard) // kit:auth
@UsePipes(new StandardSchemaValidationPipe())
export class AiController {
	constructor(private readonly ai: AiService) {}

	@Post("generate")
	@HttpCode(200)
	generate(@Body({ schema: GenerateRequestSchema }) body: GenerateRequest) {
		return this.ai.generate(body);
	}

	@Post("generate/stream")
	@HttpCode(200)
	@Header("Content-Type", "application/x-ndjson")
	@Header("Cache-Control", "no-cache")
	generateStream(
		@Body({ schema: GenerateStreamRequestSchema }) body: GenerateStreamRequest,
	) {
		return this.ai.generateStream(body);
	}
}
