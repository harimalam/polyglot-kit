import {
	BadRequestException,
	Controller,
	Get,
	Logger,
	Module,
} from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { type NestNodeApplication, NodeAdapter } from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { AllExceptionsFilter } from "./all-exceptions.filter.js";

@Controller()
class Boom {
	@Get("boom")
	boom() {
		throw new Error("db password is hunter2");
	}
	@Get("bad")
	bad() {
		throw new BadRequestException("nope");
	}
}

@Module({
	controllers: [Boom],
	providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
class TestModule {}

describe("AllExceptionsFilter", () => {
	let app: NestNodeApplication;
	beforeEach(async () => {
		const moduleRef = await Test.createTestingModule({
			imports: [TestModule],
		}).compile();
		app = moduleRef.createNestApplication<NestNodeApplication>(
			new NodeAdapter(),
		);
		await app.init();
		vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});
	});
	afterEach(() => app.close());

	it("hides unexpected errors behind the shared error body", async () => {
		const res = await app.inject({ method: "GET", url: "/boom" });
		expect(res.statusCode).toBe(500);
		expect(JSON.parse(res.body)).toEqual({
			statusCode: 500,
			message: "Internal server error",
			error: "Internal Server Error",
		});
	});

	it("leaves HttpExceptions as they are", async () => {
		const res = await app.inject({ method: "GET", url: "/bad" });
		expect(res.statusCode).toBe(400);
		expect(JSON.parse(res.body)).toMatchObject({
			statusCode: 400,
			message: "nope",
		});
	});
});
