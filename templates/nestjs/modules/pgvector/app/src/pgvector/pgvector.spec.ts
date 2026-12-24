import { PgvectorService } from "./pgvector.module.js";

describe("PgvectorService", () => {
	it("does nothing without a database", async () => {
		const db = { transaction: vi.fn(), execute: vi.fn() };
		const service = new PgvectorService(
			db as never,
			{
				enabled: false,
			} as never,
		);

		await service.onModuleInit();

		await expect(service.status()).resolves.toBe("disabled");
		expect(db.transaction).not.toHaveBeenCalled();
	});
});
