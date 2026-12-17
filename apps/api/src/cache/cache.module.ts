import {
	Global,
	Inject,
	Injectable,
	Logger,
	Module,
	type OnModuleDestroy,
	type OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Redis } from "ioredis";
import { ReadinessService } from "../common/readiness.js";
import { type Env, readSecret } from "../config/env.js";

export const VALKEY = Symbol("VALKEY");

/**
 * A small JSON cache on Valkey (Redis protocol). Without VALKEY_HOST it degrades to "always a
 * miss", so code written against it works unchanged with no cache running.
 * Never cache anything per user without the user id in the key.
 */
@Injectable()
export class CacheService implements OnModuleInit, OnModuleDestroy {
	private readonly logger = new Logger(CacheService.name);

	constructor(
		@Inject(VALKEY) private readonly client: Redis | null,
		private readonly readiness?: ReadinessService,
	) {}

	onModuleInit() {
		this.readiness?.register("cache", () => this.status());
	}

	get enabled() {
		return this.client !== null;
	}

	async get<T>(key: string): Promise<T | undefined> {
		if (!this.client) return undefined;
		const raw = await this.client.get(key);
		return raw === null ? undefined : (JSON.parse(raw) as T);
	}

	async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
		if (!this.client) return;
		await this.client.set(key, JSON.stringify(value), "EX", ttlSeconds);
	}

	async del(key: string): Promise<void> {
		if (!this.client) return;
		await this.client.del(key);
	}

	/** Return the cached value, or compute, store and return it. */
	async remember<T>(
		key: string,
		ttlSeconds: number,
		compute: () => Promise<T>,
	): Promise<T> {
		const hit = await this.get<T>(key);
		if (hit !== undefined) return hit;
		const value = await compute();
		await this.set(key, value, ttlSeconds);
		return value;
	}

	async status(): Promise<"up" | "down" | "disabled"> {
		if (!this.client) return "disabled";
		try {
			return (await this.client.ping()) === "PONG" ? "up" : "down";
		} catch (error) {
			this.logger.warn("Cache check failed", { error: String(error) });
			return "down";
		}
	}

	async onModuleDestroy() {
		await this.client?.quit().catch(() => undefined);
	}
}

@Global()
@Module({
	providers: [
		{
			provide: VALKEY,
			inject: [ConfigService],
			useFactory: (config: ConfigService<Env, true>) => {
				const host = config.get("VALKEY_HOST");
				if (!host) return null;
				return new Redis({
					host,
					port: config.get("VALKEY_PORT"),
					password: readSecret(
						config.get("VALKEY_PASSWORD"),
						config.get("VALKEY_PASSWORD_FILE"),
					),
					maxRetriesPerRequest: 2,
				});
			},
		},
		CacheService,
	],
	exports: [CacheService],
})
export class CacheModule {}
