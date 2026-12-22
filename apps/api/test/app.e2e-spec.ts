import { type NestNodeApplication, NodeAdapter } from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { AppModule } from "./../src/app.module.js";

describe("AppController (e2e)", () => {
	let app: NestNodeApplication;

	beforeEach(async () => {
		const moduleFixture = await Test.createTestingModule({
			imports: [AppModule],
		}).compile();

		app = moduleFixture.createNestApplication<NestNodeApplication>(
			new NodeAdapter(),
		);
		await app.init();
	});

	it("/ (GET)", async () => {
		const res = await app.inject({ method: "GET", url: "/" });
		expect(res.statusCode).toBe(200);
		expect(res.body).toBe("Hello World!");
	});

	it("serves the OpenAPI document and the docs page", async () => {
		const spec = await app.inject({ method: "GET", url: "/openapi.json" });
		expect(spec.statusCode).toBe(200);
		expect(JSON.parse(spec.body).paths["/healthz"]).toBeDefined();
		const page = await app.inject({ method: "GET", url: "/docs" });
		expect(page.statusCode).toBe(200);
		expect(page.headers["content-type"]).toContain("text/html");
		expect(page.headers["content-security-policy"]).toContain("jsdelivr");
	});

	it("answers unknown routes with the shared error body", async () => {
		const res = await app.inject({ method: "GET", url: "/nope" });
		expect(res.statusCode).toBe(404);
		expect(JSON.parse(res.body)).toMatchObject({
			statusCode: 404,
			error: "Not Found",
		});
	});

	afterEach(async () => {
		await app.close();
	});
});
