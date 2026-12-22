import { EventEmitter } from "node:events";
import { Logger } from "@nestjs/common";
import { accessLog } from "./access-log.js";

function request(url: string, statusCode = 200) {
	const res = Object.assign(new EventEmitter(), { statusCode });
	const next = vi.fn();
	accessLog({ method: "GET", url, id: "r1" } as never, res as never, next);
	res.emit("finish");
	return next;
}

describe("accessLog", () => {
	afterEach(() => vi.restoreAllMocks());

	it("logs method, path without query, status and request id", () => {
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation(() => {});
		const next = request("/items?token=secret", 201);
		expect(next).toHaveBeenCalled();
		expect(log).toHaveBeenCalledWith(
			expect.stringMatching(/^GET \/items 201 \d+ms id=r1$/),
		);
	});

	it("skips health probes", () => {
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation(() => {});
		request("/healthz");
		request("/readyz");
		expect(log).not.toHaveBeenCalled();
	});
});
