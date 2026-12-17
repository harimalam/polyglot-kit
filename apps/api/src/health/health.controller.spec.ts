import { ServiceUnavailableException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { AiService } from "../ai/ai.service.js";
import { CacheService } from "../cache/cache.module.js";
import { DatabaseService } from "../database/database.module.js";
import { HealthController } from "./health.controller.js";

describe("HealthController", () => {
	const ai = { isReady: vi.fn() };
	const database = { status: vi.fn() };
	const cache = { status: vi.fn() };
	let controller: HealthController;

	beforeEach(async () => {
		vi.resetAllMocks();
		database.status.mockResolvedValue("disabled");
		cache.status.mockResolvedValue("disabled");
		const moduleRef = await Test.createTestingModule({
			controllers: [HealthController],
			providers: [
				{ provide: AiService, useValue: ai },
				{ provide: DatabaseService, useValue: database },
				{ provide: CacheService, useValue: cache },
			],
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

	it("includes the database when one is configured, and is 503 when it is down", async () => {
		ai.isReady.mockResolvedValue(true);
		database.status.mockResolvedValue("up");
		await expect(controller.ready()).resolves.toEqual({
			status: "ok",
			checks: { aiGrpc: "up", database: "up" },
		});
		database.status.mockResolvedValue("down");
		await expect(controller.ready()).rejects.toBeInstanceOf(
			ServiceUnavailableException,
		);
	});
});
