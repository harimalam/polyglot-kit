import { builtinModules } from "node:module";
import { defineConfig } from "vite";

// Bundles the Electron main process and preload (CommonJS: sandboxed preloads cannot be ES modules).
export default defineConfig({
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
