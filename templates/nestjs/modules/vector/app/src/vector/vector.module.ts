import {
	BadGatewayException,
	Injectable,
	Module,
	type OnModuleInit,
	ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectDrizzle } from "@nestjs/drizzle";
import { sql } from "drizzle-orm";
import { type Env, readSecret } from "../config/env.js";
import {
	type Database,
	DatabaseModule,
	DatabaseService,
} from "../database/database.module.js";

export interface Match {
	id: string;
	content: string;
	metadata: Record<string, unknown>;
	/** Cosine similarity: 1 is identical. */
	score: number;
}

// Arbitrary constant shared by every replica: only one creates the table at a time.
const LOCK_ID = 727_427_002;

/**
 * Text and its embedding in pgvector, searched per owner. Embeddings come from any OpenAI-compatible
 * `POST {EMBEDDINGS_URL}/embeddings`. Unset EMBEDDINGS_URL (or no database) leaves the module idle.
 *
 * shortcut: the table is created at startup, outside the migrations; changing EMBEDDINGS_DIMENSIONS
 * means dropping the `embeddings` table and adding the text again.
 */
@Injectable()
export class VectorService implements OnModuleInit {
	constructor(
		@InjectDrizzle() private readonly db: Database,
		private readonly database: DatabaseService,
		private readonly config: ConfigService<Env, true>,
	) {}

	get enabled() {
		return this.database.enabled && Boolean(this.config.get("EMBEDDINGS_URL"));
	}

	async onModuleInit() {
		if (!this.enabled) return;
		const size = sql.raw(String(this.config.get("EMBEDDINGS_DIMENSIONS")));
		await this.db.transaction(async (tx) => {
			await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_ID})`);
			await tx.execute(sql`create extension if not exists vector`);
			await tx.execute(sql`create table if not exists embeddings (
				id uuid primary key default gen_random_uuid(),
				owner_id text not null,
				content text not null,
				metadata jsonb not null default '{}',
				embedding vector(${size}) not null,
				created_at timestamptz not null default now()
			)`);
			await tx.execute(
				sql`create index if not exists embeddings_owner on embeddings (owner_id)`,
			);
			await tx.execute(
				sql`create index if not exists embeddings_vector on embeddings using hnsw (embedding vector_cosine_ops)`,
			);
		});
	}

	/** Store a piece of text for an owner (a user id, a tenant id). Returns its id. */
	async add(
		ownerId: string,
		content: string,
		metadata: Record<string, unknown> = {},
	): Promise<string> {
		const vector = await this.embed(content);
		const result = await this.db.execute(
			sql`insert into embeddings (owner_id, content, metadata, embedding)
				values (${ownerId}, ${content}, ${JSON.stringify(metadata)}::jsonb, ${vector}::vector)
				returning id`,
		);
		return String(result.rows[0]?.id);
	}

	/** The owner's closest texts. Another owner's rows are filtered out in the query itself. */
	async search(ownerId: string, query: string, limit = 5): Promise<Match[]> {
		const vector = await this.embed(query);
		const result = await this.db.execute(
			sql`select id, content, metadata, 1 - (embedding <=> ${vector}::vector) as score
				from embeddings where owner_id = ${ownerId}
				order by embedding <=> ${vector}::vector limit ${limit}`,
		);
		return result.rows as unknown as Match[];
	}

	async remove(ownerId: string, id: string): Promise<void> {
		this.assertEnabled();
		await this.db.execute(
			sql`delete from embeddings where id = ${id} and owner_id = ${ownerId}`,
		);
	}

	/** The embedding of `text`, written the way pgvector reads it. */
	async embed(text: string): Promise<string> {
		this.assertEnabled();
		const key = readSecret(
			this.config.get("EMBEDDINGS_API_KEY"),
			this.config.get("EMBEDDINGS_API_KEY_FILE"),
		);
		const url = this.config.get("EMBEDDINGS_URL") as string;
		const response = await fetch(`${url.replace(/\/+$/, "")}/embeddings`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				...(key ? { authorization: `Bearer ${key}` } : {}),
			},
			body: JSON.stringify({
				model: this.config.get("EMBEDDINGS_MODEL"),
				input: text,
			}),
			signal: AbortSignal.timeout(30_000),
		}).catch(() => undefined);
		const body = response?.ok
			? ((await response.json()) as { data?: { embedding?: number[] }[] })
			: undefined;
		const embedding = body?.data?.[0]?.embedding;
		if (embedding?.length !== this.config.get("EMBEDDINGS_DIMENSIONS")) {
			throw new BadGatewayException("The embeddings service failed");
		}
		return JSON.stringify(embedding);
	}

	private assertEnabled() {
		if (!this.enabled) {
			throw new ServiceUnavailableException(
				"Vector search is not configured (set DB_HOST and EMBEDDINGS_URL)",
			);
		}
	}
}

/** Inject `VectorService` wherever you need it: import VectorModule in that module. */
@Module({
	imports: [DatabaseModule],
	providers: [VectorService],
	exports: [VectorService],
})
export class VectorModule {}
