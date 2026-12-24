import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * Tables live here (or are re-exported from per-feature files). After changing them run
 * `pnpm --filter api db:generate`, review the SQL in `drizzle/`, and commit it. Migrations run
 * at startup under an advisory lock (see migrate.ts), so keep them backwards compatible
 * (expand, then contract) so old and new replicas can run side by side during a rolling update.
 */
export const items = pgTable("items", {
	id: uuid("id").primaryKey().defaultRandom(),
	title: text("title").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
});

// kit:begin users
/** One row per person who has signed in. `id` is the Keycloak subject (`sub`). */
export const users = pgTable("users", {
	id: text("id").primaryKey(),
	email: text("email"),
	name: text("name"),
	createdAt: timestamp("created_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
});
// kit:end users
