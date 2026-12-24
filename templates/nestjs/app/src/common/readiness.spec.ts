import { ReadinessService } from "./readiness.js";

describe("ReadinessService", () => {
	it("is empty (ready) with nothing registered", async () => {
		expect(await new ReadinessService().run()).toEqual({});
	});

	it("reports each check, leaves out disabled ones and treats a throw as down", async () => {
		const readiness = new ReadinessService();
		readiness.register("database", async () => "up");
		readiness.register("cache", async () => "disabled");
		readiness.register("upstream", async () => {
			throw new Error("boom");
		});
		expect(await readiness.run()).toEqual({ database: "up", upstream: "down" });
	});
});
