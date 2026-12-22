import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { ConfigService } from "@nestjs/config";
import { AiController } from "../ai/ai.controller.js"; // kit:ai-service
import { AppController } from "../app.controller.js";
import { HealthController } from "../health/health.controller.js";
import { DocsController } from "./docs.controller.js";
import { buildOpenApi } from "./openapi.js";

const config = (values: Record<string, unknown>) =>
	new ConfigService(values) as never;

describe("OpenAPI document", () => {
	// Every route of the app's controllers must be described (the docs controller itself excepted).
	it("describes every controller route", () => {
		const controllers = [
			AppController,
			HealthController,
			AiController, // kit:ai-service
		];
		const documented = buildOpenApi().paths as Record<string, object>;
		for (const controller of controllers) {
			const prefix = Reflect.getMetadata(PATH_METADATA, controller) as string;
			for (const name of Object.getOwnPropertyNames(controller.prototype)) {
				const handler = (
					controller.prototype as unknown as Record<string, object>
				)[name] as object;
				const method = Reflect.getMetadata(METHOD_METADATA, handler);
				if (method === undefined) continue;
				const sub = Reflect.getMetadata(PATH_METADATA, handler) as string;
				const path = `/${[prefix, sub].filter((p) => p && p !== "/").join("/")}`;
				expect(
					documented,
					`${path} is not in the OpenAPI document`,
				).toHaveProperty([path]);
			}
		}
	});

	// kit:begin ai-service
	it("builds the request schema from the contract", () => {
		const doc = buildOpenApi() as never as {
			paths: Record<
				string,
				{
					post: {
						requestBody: {
							content: Record<string, { schema: { required: string[] } }>;
						};
					};
				}
			>;
		};
		expect(
			doc.paths["/ai/generate"]?.post.requestBody.content["application/json"]
				?.schema.required,
		).toEqual(["prompt"]);
	});
	// kit:end ai-service
});

describe("DocsController", () => {
	it("serves the spec and the page outside production", () => {
		const docs = new DocsController(config({ NODE_ENV: "development" }));
		expect(docs.spec().openapi).toBe("3.0.3");
		expect(docs.page()).toContain("/openapi.json");
	});

	it("is a 404 in production unless DOCS_ENABLED=true", () => {
		expect(() =>
			new DocsController(config({ NODE_ENV: "production" })).spec(),
		).toThrow();
		expect(() =>
			new DocsController(
				config({ NODE_ENV: "production", DOCS_ENABLED: false }),
			).page(),
		).toThrow();
		expect(
			new DocsController(
				config({ NODE_ENV: "production", DOCS_ENABLED: true }),
			).spec(),
		).toBeDefined();
	});

	it("can be switched off in development", () => {
		expect(() =>
			new DocsController(
				config({ NODE_ENV: "development", DOCS_ENABLED: false }),
			).spec(),
		).toThrow();
	});
});
