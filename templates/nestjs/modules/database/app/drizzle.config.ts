import { defineConfig } from "drizzle-kit";

// Only used by `pnpm --filter api db:generate` (writes SQL to ./drizzle from src/database/schema.ts).
export default defineConfig({
	dialect: "postgresql",
	schema: "./src/database/schema.ts",
	out: "./drizzle",
});
