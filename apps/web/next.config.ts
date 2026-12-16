import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	cacheComponents: true,
	partialPrefetching: true,
	// Self-contained server bundle for Docker (apps/web/Dockerfile).
	// Shared workspace packages ship TypeScript source (no build step): let Next compile them.
	transpilePackages: ["@kit/api-client", "@kit/features", "@kit/tokens"],
	output: "standalone",
	// Monorepo: trace dependencies from the repo root so workspace packages are included.
	outputFileTracingRoot: path.join(__dirname, "../.."),
	turbopack: {
		rules: {
			"*.css": {
				loaders: ["@tailwindcss/turbopack"],
				as: "*.css",
			},
		},
	},
};

export default nextConfig;
