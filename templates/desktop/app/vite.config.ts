import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Tauri loads the built files from disk, so this is a plain static SPA (no server).
export default defineConfig({
	plugins: [react()],
	clearScreen: false,
	server: { port: 1420, strictPort: true },
	build: { target: "es2022", outDir: "dist" },
});
