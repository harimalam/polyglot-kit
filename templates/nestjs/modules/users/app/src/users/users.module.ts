import { Injectable, Logger, Module } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import {
	type Database,
	DatabaseModule,
	DatabaseService,
} from "../database/database.module.js";
import { users } from "../database/schema.js";

/**
 * Keeps the users table in step with Keycloak: a row on someone's first request, updated when the
 * token shows a new name or email. Someone disabled or deleted in Keycloak keeps their row.
 *
 * shortcut: what was already written is remembered per process; a row deleted by hand returns after
 * a restart.
 */
@Injectable()
export class UsersService {
	private readonly logger = new Logger(UsersService.name);
	private readonly written = new Map<string, string>();

	constructor(
		@InjectDrizzle() private readonly db: Database,
		private readonly database: DatabaseService,
	) {}

	async sync(user: { id: string; email?: string; name?: string }) {
		const seen = JSON.stringify([user.email, user.name]);
		if (!this.database.enabled || this.written.get(user.id) === seen) return;
		const profile = { email: user.email ?? null, name: user.name ?? null };
		try {
			await this.db
				.insert(users)
				.values({ id: user.id, ...profile })
				.onConflictDoUpdate({
					target: users.id,
					set: { ...profile, updatedAt: new Date() },
				});
		} catch (error) {
			// Signing in must not depend on this write; the next request tries again.
			this.logger.warn("User sync failed", { error: String(error) });
			return;
		}
		if (this.written.size >= 10_000) this.written.clear();
		this.written.set(user.id, seen);
	}
}

@Module({
	imports: [DatabaseModule],
	providers: [UsersService],
	exports: [UsersService],
})
export class UsersModule {}
