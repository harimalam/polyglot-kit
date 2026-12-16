import { createApiClient } from "@kit/api-client";

// NEXT_PUBLIC_* is inlined at build time (see the build-arg in apps/web/Dockerfile).
export const apiClient = createApiClient({
	baseUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001",
});
