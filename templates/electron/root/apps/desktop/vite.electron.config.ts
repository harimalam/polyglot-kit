import { builtinModules } from "node:module";
import { defineConfig } from "vite";

// Bundles the Electron main process and preload (CommonJS: sandboxed preloads cannot be ES modules).
export default defineConfig({
	// Public values, fixed in the built app. Set them when you build for another environment.
	define: {
		__API_ORIGIN__: JSON.stringify(
			new URL(process.env.VITE_API_URL || "http://localhost:3001").origin,
		),
		// kit:begin auth-ui
		__OIDC_ISSUER__: JSON.stringify(
			process.env.VITE_OIDC_ISSUER || "http://localhost:8080/realms/kit",
		),
		__OIDC_CLIENT_ID__: JSON.stringify(
			process.env.VITE_OIDC_CLIENT_ID ?? "kit-desktop",
		),
		// kit:end auth-ui
	},
	build: {
		outDir: "dist-electron",
		emptyOutDir: true,
		target: "node22",
		minify: false,
		lib: {
			entry: { main: "electron/main.ts", preload: "electron/preload.ts" },
			formats: ["cjs"],
			fileName: (_format, name) => `${name}.cjs`,
		},
		rollupOptions: {
			external: ["electron", ...builtinModules, /^node:/],
		},
	},
});
