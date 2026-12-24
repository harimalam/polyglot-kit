import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { app, BrowserWindow, protocol, session, shell } from "electron";
import { registerAuth } from "./auth"; // kit:auth-ui

/**
 * Electron main process. The renderer is the same static Vite bundle the Tauri shell loads.
 *
 * Security posture (see docs/desktop.md): the renderer is sandboxed with no Node, context isolation
 * is on, navigation and new windows are blocked, and the packaged app is served from a custom
 * `app://bundle` origin (not file://) so the API can allow exactly that origin through CORS.
 */

const SCHEME = "app";
const ORIGIN = `${SCHEME}://bundle`;
const devUrl = process.env.ELECTRON_RENDERER_URL; // set by `pnpm dev:electron`, never in a packaged app
const smoke = process.env.KIT_SMOKE === "1"; // CI: load the page, report, exit

// The API address the app was built with (vite.electron.config.ts).
declare const __API_ORIGIN__: string;
// Tighten connect-src (drop https:) before you ship.
const CSP = `default-src 'self'; connect-src 'self' ${__API_ORIGIN__} https:; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'`;

const MIME: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".ico": "image/x-icon",
	".woff2": "font/woff2",
};

protocol.registerSchemesAsPrivileged([
	{
		scheme: SCHEME,
		privileges: { standard: true, secure: true, supportFetchAPI: true },
	},
]);

const bundleRoot = () => join(app.getAppPath(), "dist");

/** Serve the built renderer; anything outside dist/ is refused. */
async function serveBundle(request: Request): Promise<Response> {
	const { pathname } = new URL(request.url);
	const wanted = normalize(
		pathname === "/" ? "/index.html" : decodeURIComponent(pathname),
	);
	const file = join(bundleRoot(), wanted);
	if (!file.startsWith(bundleRoot() + sep)) {
		return new Response("Forbidden", { status: 403 });
	}
	try {
		const body = await readFile(file);
		return new Response(new Uint8Array(body), {
			headers: {
				"content-type": MIME[extname(file)] ?? "application/octet-stream",
				"content-security-policy": CSP,
			},
		});
	} catch {
		return new Response("Not found", { status: 404 });
	}
}

function createWindow() {
	const win = new BrowserWindow({
		width: 900,
		height: 640,
		minWidth: 480,
		minHeight: 360,
		title: "Kit Desktop",
		show: !smoke,
		webPreferences: {
			preload: join(__dirname, "preload.cjs"),
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
		},
	});

	// Not `.origin`: it is "null" for app://, which would block the app's own pages.
	const site = (url: string) => {
		const { protocol, host } = new URL(url);
		return `${protocol}//${host}`;
	};
	const allowed = site(devUrl ?? ORIGIN);
	win.webContents.on("will-navigate", (event, url) => {
		if (site(url) !== allowed) event.preventDefault();
	});
	// Links that would open a window go to the system browser, https only.
	win.webContents.setWindowOpenHandler(({ url }) => {
		if (url.startsWith("https://")) void shell.openExternal(url);
		return { action: "deny" };
	});

	if (smoke) {
		win.webContents.on("did-finish-load", () => {
			console.log("smoke: renderer loaded");
			app.exit(0);
		});
		win.webContents.on("did-fail-load", (_e, code, description) => {
			console.error(`smoke: load failed (${code} ${description})`);
			app.exit(1);
		});
	}

	void win.loadURL(devUrl ?? `${ORIGIN}/index.html`);
}

// One window per user: a second launch focuses the first.
if (!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	app.on("second-instance", () => {
		const [win] = BrowserWindow.getAllWindows();
		if (win) {
			if (win.isMinimized()) win.restore();
			win.focus();
		}
	});
	void app.whenReady().then(() => {
		protocol.handle(SCHEME, serveBundle);
		registerAuth(devUrl ? new URL(devUrl).origin : ORIGIN); // kit:auth-ui
		// Electron grants camera, microphone, location and so on unless told not to. Allow only what you need.
		session.defaultSession.setPermissionRequestHandler(
			(_wc, _permission, done) => done(false),
		);
		session.defaultSession.setPermissionCheckHandler(() => false);
		createWindow();
		app.on("activate", () => {
			if (BrowserWindow.getAllWindows().length === 0) createWindow();
		});
	});
	app.on("window-all-closed", () => {
		if (process.platform !== "darwin") app.quit();
	});
}
