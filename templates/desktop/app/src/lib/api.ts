import { createApiClient } from "@kit/api-client";
import { authHeaders } from "../auth"; // kit:auth-ui

/**
 * Desktop apps ship as static files, so the API URL is fixed when you build:
 *   VITE_API_URL=https://api.example.com pnpm --filter desktop build
 * It is public by definition (anyone can read the app bundle): never put a secret in a VITE_* variable.
 */
export const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

export const createDesktopApiClient = () =>
	createApiClient({
		baseUrl: API_URL,
		headers: authHeaders, // kit:auth-ui
	});
