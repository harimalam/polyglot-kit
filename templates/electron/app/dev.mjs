// pnpm dev:electron: Vite dev server (hot reload) + the main process bundle + an Electron window.
import { spawn } from "node:child_process";
import electron from "electron"; // resolves to the binary path (downloads it on first use)
import { build, createServer } from "vite";

const server = await createServer({ configFile: "vite.config.ts" });
await server.listen();
await build({ configFile: "vite.electron.config.ts", logLevel: "warn" });

const child = spawn(electron, ["."], {
	stdio: "inherit",
	env: {
		...process.env,
		ELECTRON_RENDERER_URL:
			server.resolvedUrls?.local[0] ?? "http://localhost:1420",
	},
});
child.on("exit", async (code) => {
	await server.close();
	process.exit(code ?? 0);
});
