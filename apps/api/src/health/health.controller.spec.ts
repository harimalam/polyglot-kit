import { ServiceUnavailableException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { AiService } from "../ai/ai.service.js";
import { HealthController } from "./health.controller.js";

describe("HealthController", () => {
	const ai = { isReady: vi.fn() };
	let controller: HealthController;

	beforeEach(async () => {
		vi.resetAllMocks();
		const moduleRef = await Test.createTestingModule({
			controllers: [HealthController],
			providers: [{ provide: AiService, useValue: ai }],
		}).compile();
		controller = moduleRef.get(HealthController);
	});

	it("liveness never depends on downstream services", () => {
		expect(controller.live()).toEqual({ status: "ok" });
		expect(ai.isReady).not.toHaveBeenCalled();
	});

	it("readiness is ok when the AI service is reachable", async () => {
		ai.isReady.mockResolvedValue(true);
		await expect(controller.ready()).resolves.toEqual({
			status: "ok",
			checks: { aiGrpc: "up" },
		});
	});

	it("readiness is 503 when the AI service is unreachable", async () => {
		ai.isReady.mockResolvedValue(false);
		await expect(controller.ready()).rejects.toBeInstanceOf(
			ServiceUnavailableException,
		);
	});
});
