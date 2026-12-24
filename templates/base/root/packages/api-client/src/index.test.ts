import { describe, expect, it } from "vitest";
import { ApiError, createApiClient } from "./index";

function ndjsonResponse(parts: string[], init?: ResponseInit) {
	const enc = new TextEncoder();
	return new Response(
		new ReadableStream({
			start(c) {
				for (const p of parts) c.enqueue(enc.encode(p));
				c.close();
			},
		}),
		init,
	);
}

describe("api-client", () => {
	it("generate validates and returns the contract shape", async () => {
		const api = createApiClient({
			baseUrl: "http://x/",
			fetch: async (url, init) => {
				expect(String(url)).toBe("http://x/ai/generate");
				expect(JSON.parse(String(init?.body))).toEqual({ prompt: "hi" });
				return Response.json({ text: "echo: hi", model: "stub" });
			},
		});
		expect(await api.generate({ prompt: "hi" })).toEqual({
			text: "echo: hi",
			model: "stub",
		});
	});

	it("rejects invalid input before any network call", async () => {
		const api = createApiClient({
			baseUrl: "http://x",
			fetch: async () => {
				throw new Error("should not be called");
			},
		});
		await expect(api.generate({ prompt: "" })).rejects.toThrow();
	});

	it("throws ApiError with status and parsed body on non-2xx", async () => {
		const api = createApiClient({
			baseUrl: "http://x",
			fetch: async () => Response.json({ message: "nope" }, { status: 503 }),
		});
		const err = await api.generate({ prompt: "hi" }).catch((e) => e);
		expect(err).toBeInstanceOf(ApiError);
		expect(err.status).toBe(503);
		expect(err.body).toEqual({ message: "nope" });
	});

	it("reassembles NDJSON lines split across arbitrary chunk boundaries", async () => {
		const lines =
			'{"delta":"a ","done":false}\n{"delta":"b ","done":false}\n{"delta":"","done":true}\n';
		// split mid-JSON and mid-line on purpose
		const parts = [lines.slice(0, 10), lines.slice(10, 33), lines.slice(33)];
		const api = createApiClient({
			baseUrl: "http://x",
			fetch: async () => ndjsonResponse(parts),
		});
		const got: string[] = [];
		for await (const c of api.generateStream({ prompt: "x" }))
			got.push(c.delta);
		expect(got).toEqual(["a ", "b ", ""]);
	});

	it("reports a stream that stops early instead of passing it off as complete", async () => {
		const api = createApiClient({
			baseUrl: "http://x",
			fetch: async () => ndjsonResponse(['{"delta":"a ","done":false}\n']),
		});
		await expect(
			(async () => {
				for await (const _ of api.generateStream({ prompt: "x" }));
			})(),
		).rejects.toThrow("cut off");
	});

	it("passes the abort signal through and injects headers", async () => {
		let seen: RequestInit | undefined;
		const api = createApiClient({
			baseUrl: "http://x",
			headers: () => ({ authorization: "Bearer t" }),
			fetch: async (_u, init) => {
				seen = init;
				return ndjsonResponse(['{"delta":"","done":true}\n']);
			},
		});
		const ac = new AbortController();
		for await (const _ of api.generateStream(
			{ prompt: "x" },
			{ signal: ac.signal },
		));
		expect(seen?.signal).toBe(ac.signal);
		expect(new Headers(seen?.headers).get("authorization")).toBe("Bearer t");
	});
});
