import { Global, Injectable, Module, type OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { QdrantClient } from "@qdrant/js-client-rest";
import { ReadinessService } from "../common/readiness.js";
import { type Env, readSecret } from "../config/env.js";

/**
 * A Qdrant client. Without QDRANT_URL `client` is null and /readyz leaves it out. Put the port in
 * the URL (the client assumes 6333). Filter by the user's or tenant's id in every query.
 */
@Injectable()
export class QdrantService implements OnModuleInit {
	readonly client: QdrantClient | null;

	constructor(
		config: ConfigService<Env, true>,
		private readonly readiness?: ReadinessService,
	) {
		const url = config.get("QDRANT_URL");
		this.client = url
			? new QdrantClient({
					url,
					apiKey: readSecret(
						config.get("QDRANT_API_KEY"),
						config.get("QDRANT_API_KEY_FILE"),
					),
					timeout: 5000,
					checkCompatibility: false,
				})
			: null;
	}

	onModuleInit() {
		this.readiness?.register("qdrant", () => this.status());
	}

	async status(): Promise<"up" | "down" | "disabled"> {
		if (!this.client) return "disabled";
		await this.client.getCollections();
		return "up";
	}
}

@Global()
@Module({ providers: [QdrantService], exports: [QdrantService] })
export class QdrantModule {}
