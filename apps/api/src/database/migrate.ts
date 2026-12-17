import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

// Arbitrary constant shared by every replica: only one of them migrates at a time.
const MIGRATION_LOCK_ID = 727_427_001;

export const migrationsFolder = join(
	dirname(fileURLToPath(import.meta.url)),
	"..",
	"..",
	"drizzle",
);

/**
 * Applies pending migrations. Safe to call from several replicas at once: the others wait on the
 * advisory lock, then find nothing left to do. The lock is session-level, so it is taken and
 * released on one dedicated connection.
 */
export async function runMigrations(db: NodePgDatabase) {
	await db.transaction(async (tx) => {
		await tx.execute(sql`select pg_advisory_xact_lock(${MIGRATION_LOCK_ID})`);
		await migrate(tx as unknown as NodePgDatabase, { migrationsFolder });
	});
}
