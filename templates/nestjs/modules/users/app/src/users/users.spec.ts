import { describe, expect, it, vi } from "vitest";
import type { Database, DatabaseService } from "../database/database.module.js";
import { UsersService } from "./users.module.js";

function setup(enabled = true) {
	const write = vi.fn().mockResolvedValue(undefined);
	const db = {
		insert: () => ({ values: () => ({ onConflictDoUpdate: write }) }),
	} as unknown as Database;
	const service = new UsersService(db, { enabled } as DatabaseService);
	return { service, write };
}

describe("UsersService", () => {
	it("writes a user once, and again only when the profile changes", async () => {
		const { service, write } = setup();
		await service.sync({ id: "u1", name: "Ada" });
		await service.sync({ id: "u1", name: "Ada" });
		await service.sync({ id: "u1", name: "Ada L" });
		expect(write).toHaveBeenCalledTimes(2);
	});

	it("does nothing without a database, and retries after a failed write", async () => {
		const off = setup(false);
		await off.service.sync({ id: "u1" });
		expect(off.write).not.toHaveBeenCalled();

		const { service, write } = setup();
		write.mockRejectedValueOnce(new Error("down"));
		await service.sync({ id: "u1" });
		await service.sync({ id: "u1" });
		expect(write).toHaveBeenCalledTimes(2);
	});
});
