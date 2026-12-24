import type { ConfigService } from "@nestjs/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../config/env.js";
import type { Database, DatabaseService } from "../database/database.module.js";
import { VectorService } from "./vector.module.js";

function service(values: Record<string, unknown>) {
	const config = { get: (name: string) => values[name] };
	return new VectorService(
		{} as Database,
		{ enabled: true } as DatabaseService,
		config as ConfigService<Env, true>,
	);
}

const configured = {
	EMBEDDINGS_URL: "http://embeddings.test/v1/",
	EMBEDDINGS_MODEL: "m",
	EMBEDDINGS_DIMENSIONS: 2,
};

describe("VectorService", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("asks the OpenAI-compatible endpoint for the embedding", async () => {
		const fetch = vi
			.fn()
			.mockResolvedValue(Response.json({ data: [{ embedding: [1, 2] }] }));
		vi.stubGlobal("fetch", fetch);
		await expect(service(configured).embed("hi")).resolves.toBe("[1,2]");
		expect(fetch.mock.calls[0]?.[0]).toBe(
			"http://embeddings.test/v1/embeddings",
		);
	});

	it("refuses a wrong size, and says so when it is not configured", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue(Response.json({ data: [{ embedding: [1] }] })),
		);
		await expect(service(configured).embed("hi")).rejects.toThrow(
			"embeddings service failed",
		);
		await expect(service({}).search("u", "q")).rejects.toThrow(
			"not configured",
		);
	});
});
