import type { Redis } from "ioredis";
import { CacheService } from "./cache.module.js";

function fakeRedis() {
	const store = new Map<string, string>();
	return {
		store,
		get: vi.fn(async (k: string) => store.get(k) ?? null),
		set: vi.fn(async (k: string, v: string) => void store.set(k, v)),
		del: vi.fn(async (k: string) => void store.delete(k)),
		ping: vi.fn(async () => "PONG"),
		quit: vi.fn(async () => "OK"),
	};
}

describe("CacheService", () => {
	it("is a harmless no-op without a client", async () => {
		const cache = new CacheService(null);
		expect(cache.enabled).toBe(false);
		await cache.set("k", 1, 10);
		expect(await cache.get("k")).toBeUndefined();
		expect(await cache.status()).toBe("disabled");
		await expect(cache.remember("k", 10, async () => 7)).resolves.toBe(7);
	});

	it("round-trips JSON and expires with EX", async () => {
		const redis = fakeRedis();
		const cache = new CacheService(redis as unknown as Redis);
		await cache.set("user:1", { name: "Ada" }, 30);
		expect(redis.set).toHaveBeenCalledWith(
			"user:1",
			'{"name":"Ada"}',
			"EX",
			30,
		);
		expect(await cache.get("user:1")).toEqual({ name: "Ada" });
	});

	it("remember computes once, then serves the cached value", async () => {
		const redis = fakeRedis();
		const cache = new CacheService(redis as unknown as Redis);
		const compute = vi.fn(async () => ({ n: 1 }));
		await cache.remember("k", 5, compute);
		await cache.remember("k", 5, compute);
		expect(compute).toHaveBeenCalledTimes(1);
	});

	it("reports down when the server does not answer", async () => {
		const redis = fakeRedis();
		redis.ping.mockRejectedValue(new Error("ECONNREFUSED"));
		expect(await new CacheService(redis as unknown as Redis).status()).toBe(
			"down",
		);
	});
});
