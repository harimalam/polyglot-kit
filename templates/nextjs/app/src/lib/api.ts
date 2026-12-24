import { createApiClient } from "@kit/api-client";
import { authHeaders } from "./auth"; // kit:auth-ui

declare global {
	interface Window {
		__KIT_CONFIG__?: {
			apiUrl?: string;
			oidc?: { issuer?: string; clientId?: string }; // kit:auth-ui
		};
	}
}

const DEFAULT_API_URL = "http://localhost:3001";

/**
 * The API URL is runtime configuration, not a build-time constant: the browser gets it from
 * /runtime-config.js (see app/runtime-config.js/route.ts) and the server reads API_URL directly.
 * One image therefore serves every environment.
 */
export function resolveApiUrl(): string {
	if (typeof window !== "undefined") {
		return window.__KIT_CONFIG__?.apiUrl ?? DEFAULT_API_URL;
	}
	return process.env.API_URL ?? DEFAULT_API_URL;
}

export const createWebApiClient = () =>
	createApiClient({
		baseUrl: resolveApiUrl(),
		headers: authHeaders, // kit:auth-ui
	});
