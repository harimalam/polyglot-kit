import { connection } from "next/server";

/**
 * Runtime configuration for the browser. NEXT_PUBLIC_* values are frozen into the bundle at build
 * time, which would force one image per environment. This script reads the server's environment on
 * every request instead, so the same image runs in dev, staging and production.
 * Only put values here that are safe to show to every visitor (never secrets).
 */
export async function GET() {
	await connection();
	const config = {
		apiUrl: process.env.API_URL ?? "http://localhost:3001",
		// kit:begin auth-ui
		oidc: {
			issuer: process.env.KEYCLOAK_ISSUER,
			clientId: process.env.KEYCLOAK_WEB_CLIENT_ID ?? "kit-web",
		},
		// kit:end auth-ui
	};
	return new Response(`window.__KIT_CONFIG__=${JSON.stringify(config)};`, {
		headers: {
			"content-type": "application/javascript; charset=utf-8",
			"cache-control": "no-store",
		},
	});
}
