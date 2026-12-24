import { ServiceUnavailableException } from "@nestjs/common";
import { ReadinessService } from "../common/readiness.js";
import { HealthController } from "./health.controller.js";

describe("HealthController", () => {
	const readiness = new ReadinessService();
	const controller = new HealthController(readiness);

	it("liveness never depends on downstream services", () => {
		const probe = vi.fn();
		readiness.register("probe", probe);
		expect(controller.live()).toEqual({ status: "ok" });
		expect(probe).not.toHaveBeenCalled();
	});

	it("readiness lists every registered check and is ok when all are up", async () => {
		const ready = new HealthController(
			Object.assign(new ReadinessService(), {}) as ReadinessService,
		);
		await expect(ready.ready()).resolves.toEqual({ status: "ok", checks: {} });
		const r = new ReadinessService();
		r.register("database", async () => "up");
		r.register("upstream", async () => "up");
		await expect(new HealthController(r).ready()).resolves.toEqual({
			status: "ok",
			checks: { database: "up", upstream: "up" },
		});
	});

	it("readiness is 503 when any dependency is down", async () => {
		const r = new ReadinessService();
		r.register("database", async () => "up");
		r.register("upstream", async () => "down");
		await expect(new HealthController(r).ready()).rejects.toBeInstanceOf(
			ServiceUnavailableException,
		);
	});
});
