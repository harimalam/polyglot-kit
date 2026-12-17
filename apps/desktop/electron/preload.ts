import { contextBridge } from "electron";

/**
 * The only surface the renderer sees. Keep it tiny and never expose `ipcRenderer` itself:
 * add one narrow function per capability and validate its arguments in the main process.
 */
contextBridge.exposeInMainWorld("desktop", {
	shell: "electron",
	platform: process.platform,
});
