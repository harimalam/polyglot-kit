import { Global, Injectable, Module } from "@nestjs/common";

export type CheckResult = "up" | "down" | "disabled";
type Check = () => Promise<CheckResult>;

/**
 * Readiness is the sum of the checks that modules register for themselves (`register()` in
 * onModuleInit). A module that is removed or not configured simply contributes nothing, so
 * `GET /readyz` never needs editing when features come and go.
 */
@Injectable()
export class ReadinessService {
	private readonly checks = new Map<string, Check>();

	register(name: string, check: Check) {
		this.checks.set(name, check);
	}

	/** Results by name; a check that reports "disabled" (not configured) is left out. */
	async run(): Promise<Record<string, "up" | "down">> {
		const entries = await Promise.all(
			[...this.checks].map(async ([name, check]) => {
				try {
					return [name, await check()] as const;
				} catch {
					return [name, "down"] as const;
				}
			}),
		);
		return Object.fromEntries(
			entries.filter(([, result]) => result !== "disabled"),
		) as Record<string, "up" | "down">;
	}
}

@Global()
@Module({ providers: [ReadinessService], exports: [ReadinessService] })
export class ReadinessModule {}
