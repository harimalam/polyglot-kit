import type { Feature } from "./engine.ts";
import data from "./features.json" with { type: "json" };

/**
 * Everything the CLI can remove. `paths` are deleted; `json` edits JSON files; text files carry
 * `kit:<id>` markers that the engine strips (see engine.ts). The list is collected from each
 * template folder's feature.json when the project is assembled.
 */
export const features = data as Feature[];

export const presets: Record<
	string,
	{ description: string; remove: string[]; environments: string }
> = {
	minimal: {
		description: "NestJS + Next.js only",
		remove: [
			"ai",
			"qdrant",
			"mobile",
			"desktop",
			"database",
			"cache",
			"mail",
			"storage",
			"auth",
			"monitoring",
			"scan",
		],
		environments: "dev,prod",
	},
	hackathon: {
		description:
			"Fastest path: web, api, database and the AI service; one environment (dev)",
		remove: [
			"ai-database",
			"ai-cache",
			"ai-storage",
			"ai-pgvector",
			"ai-qdrant",
			"pgvector",
			"qdrant",
			"mobile",
			"desktop",
			"cache",
			"mail",
			"storage",
			"auth",
		],
		environments: "dev",
	},
	solo: {
		description:
			"Everything a product needs except desktop, Keycloak and a vector DB",
		remove: [
			"ai-database",
			"ai-cache",
			"ai-storage",
			"ai-pgvector",
			"ai-qdrant",
			"pgvector",
			"qdrant",
			"desktop",
			"auth",
		],
		environments: "dev,prod",
	},
	enterprise: {
		description:
			"Everything (pgvector, not Qdrant), with dev, staging and prod",
		remove: ["qdrant", "ai-qdrant"],
		environments: "dev,staging,prod",
	},
};
