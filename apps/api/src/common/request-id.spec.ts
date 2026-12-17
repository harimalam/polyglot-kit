import { requestId } from "./request-id.js";

function run(header?: string) {
	const req = {
		headers: header === undefined ? {} : { "x-request-id": header },
	} as never;
	const setHeader = vi.fn();
	const next = vi.fn();
	requestId(req, { setHeader } as never, next);
	return { id: (req as { id: string }).id, setHeader, next };
}

describe("requestId", () => {
	it("generates an id and sets the response header", () => {
		const { id, setHeader, next } = run();
		expect(id).toMatch(/^[0-9a-f-]{36}$/);
		expect(setHeader).toHaveBeenCalledWith("x-request-id", id);
		expect(next).toHaveBeenCalled();
	});

	it("keeps a safe client id", () => {
		expect(run("abc-123_X.y").id).toBe("abc-123_X.y");
	});

	it("replaces an unsafe or oversized client id", () => {
		expect(run("bad id\nwith newline").id).toMatch(/^[0-9a-f-]{36}$/);
		expect(run("x".repeat(200)).id).toMatch(/^[0-9a-f-]{36}$/);
	});
});
