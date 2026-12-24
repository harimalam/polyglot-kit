export type Shell = "electron" | "tauri" | "browser";

/** Which desktop shell is hosting this page (the same bundle runs in Electron, Tauri or a browser). */
export function detectShell(): Shell {
	const w = window as unknown as {
		desktop?: { shell?: string };
		__TAURI_INTERNALS__?: unknown;
	};
	if (w.desktop?.shell === "electron") return "electron";
	if (w.__TAURI_INTERNALS__) return "tauri";
	return "browser";
}
