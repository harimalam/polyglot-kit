import { createApiClient } from "@kit/api-client";
import { fetch as expoFetch } from "expo/fetch";

// EXPO_PUBLIC_* is inlined at build time. On the Android emulator the host is 10.0.2.2,
// on a physical device use your machine's LAN IP.
export const apiClient = createApiClient({
	baseUrl: process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3001",
	// React Native's global fetch cannot stream response bodies; expo/fetch can.
	fetch: expoFetch as unknown as typeof globalThis.fetch,
});
