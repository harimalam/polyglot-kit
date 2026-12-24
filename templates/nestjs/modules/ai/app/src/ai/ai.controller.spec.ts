import { Test } from "@nestjs/testing";
import { AiController } from "./ai.controller.js";
import { AiService } from "./ai.service.js";

describe("AiController", () => {
	const ai = { generate: vi.fn(), generateStream: vi.fn() };
	let controller: AiController;

	beforeEach(async () => {
		vi.resetAllMocks();
		const moduleRef = await Test.createTestingModule({
			controllers: [AiController],
			providers: [{ provide: AiService, useValue: ai }],
		}).compile();
		controller = moduleRef.get(AiController);
	});

	it("delegates generate to the service", async () => {
		ai.generate.mockResolvedValue({ text: "echo: hi", model: "stub" });
		await expect(controller.generate({ prompt: "hi" })).resolves.toEqual({
			text: "echo: hi",
			model: "stub",
		});
		expect(ai.generate).toHaveBeenCalledWith({ prompt: "hi" });
	});

	it("returns the service stream untouched", () => {
		const stream = new ReadableStream<string>();
		ai.generateStream.mockReturnValue(stream);
		expect(controller.generateStream({ prompt: "hi" })).toBe(stream);
	});
});
