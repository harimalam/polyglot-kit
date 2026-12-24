import { QdrantService } from "./qdrant.module.js";

const config = (env: Record<string, string>) =>
	({ get: (key: string) => env[key] }) as never;

describe("QdrantService", () => {
	it("has no client and is left out of readiness without a URL", async () => {
		const service = new QdrantService(config({}));

		expect(service.client).toBeNull();
		await expect(service.status()).resolves.toBe("disabled");
	});

	it("builds a client from the URL", () => {
		const service = new QdrantService(
			config({ QDRANT_URL: "http://127.0.0.1:6333" }),
		);

		expect(service.client).not.toBeNull();
	});
});
