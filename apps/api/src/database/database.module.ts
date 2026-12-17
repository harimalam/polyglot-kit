import {
	Inject,
	Injectable,
	Logger,
	Module,
	type OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DrizzleModule, InjectDrizzle } from "@nestjs/drizzle";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { ReadinessService } from "../common/readiness.js";
import { databaseUrl, type Env } from "../config/env.js";
import { runMigrations } from "./migrate.js";
import * as schema from "./schema.js";

export type Database = NodePgDatabase<typeof schema>;

export const DATABASE_ENABLED = Symbol("DATABASE_ENABLED");

@Injectable()
export class DatabaseService implements OnModuleInit {
	private readonly logger = new Logger(DatabaseService.name);

	constructor(
		@InjectDrizzle() private readonly db: Database,
		@Inject(DATABASE_ENABLED) readonly enabled: boolean,
		private readonly config: ConfigService<Env, true>,
		private readonly readiness: ReadinessService,
	) {}

	async onModuleInit() {
		this.readiness.register("database", () => this.status());
		if (!this.enabled || !this.config.get("DB_MIGRATE_ON_START")) return;
		await runMigrations(this.db as unknown as NodePgDatabase);
		this.logger.log("Database migrations are up to date");
	}

	/** Readiness: "disabled" when no database is configured, otherwise whether `select 1` works. */
	async status(): Promise<"up" | "down" | "disabled"> {
		if (!this.enabled) return "disabled";
		try {
			await this.db.execute(sql`select 1`);
			return "up";
		} catch (error) {
			this.logger.warn("Database check failed", { error: String(error) });
			return "down";
		}
	}
}

/**
 * PostgreSQL through Drizzle. Inject the client with `@InjectDrizzle() private readonly db: Database`.
 * The pool connects lazily, so an app without DB_HOST boots and serves normally.
 */
@Module({
	imports: [
		DrizzleModule.forRootAsync({
			inject: [ConfigService],
			useFactory: (config: ConfigService<Env, true>) => ({
				drizzle,
				connection:
					databaseUrl({
						DB_HOST: config.get("DB_HOST"),
						DB_PORT: config.get("DB_PORT"),
						DB_USER: config.get("DB_USER"),
						DB_NAME: config.get("DB_NAME"),
						DB_PASSWORD: config.get("DB_PASSWORD"),
						DB_PASSWORD_FILE: config.get("DB_PASSWORD_FILE"),
					}) ?? "postgres://kit@127.0.0.1:5432/api",
				schema,
			}),
		}),
	],
	providers: [
		{
			provide: DATABASE_ENABLED,
			inject: [ConfigService],
			useFactory: (config: ConfigService<Env, true>) =>
				Boolean(config.get("DB_HOST")),
		},
		DatabaseService,
	],
	exports: [DatabaseService, DrizzleModule],
})
export class DatabaseModule {}
