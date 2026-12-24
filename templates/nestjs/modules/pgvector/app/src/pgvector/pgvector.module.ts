import { Injectable, Module, type OnModuleInit } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import { sql } from "drizzle-orm";
import { ReadinessService } from "../common/readiness.js";
import {
	type Database,
	DatabaseModule,
	DatabaseService,
} from "../database/database.module.js";

// Arbitrary constant shared by every replica: only one creates the extension at a time.
const LOCK_ID = 727_427_002;

/**
 * pgvector on the app's Postgres: turns the `vector` extension on at startup and reports it in
 * /readyz. Query it through the database connection. Without a database it does nothing.
 */
@Injectable()
export class PgvectorService implements OnModuleInit {
	constructor(
		@InjectDrizzle() private readonly db: Database,
		private readonly database: DatabaseService,
		private readonly readiness?: ReadinessService,
	) {}

	async onModuleInit() {
		this.readiness?.register("pgvector", () => this.status());
		if (!this.database.enabled) return;
		await this.db.transaction(async (tx) => {
			await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_ID})`);
			await tx.execute(sql`create extension if not exists vector`);
		});
	}

	async status(): Promise<"up" | "down" | "disabled"> {
		if (!this.database.enabled) return "disabled";
		const found = await this.db.execute(
			sql`select 1 from pg_extension where extname = 'vector'`,
		);
		return found.rows.length ? "up" : "down";
	}
}

@Module({
	imports: [DatabaseModule],
	providers: [PgvectorService],
})
export class PgvectorModule {}
