import {
	contextBridge,
	ipcRenderer, // kit:auth-ui
} from "electron";

/**
 * The only surface the renderer sees. Keep it tiny and never expose `ipcRenderer` itself:
 * add one narrow function per capability and validate its arguments in the main process.
 */
contextBridge.exposeInMainWorld("desktop", {
	shell: "electron",
	platform: process.platform,
	// kit:begin auth-ui
	auth: {
		login: () => ipcRenderer.invoke("auth:login"),
		logout: () => ipcRenderer.invoke("auth:logout"),
		token: () => ipcRenderer.invoke("auth:token"),
		user: () => ipcRenderer.invoke("auth:user"),
	},
	// kit:end auth-ui
});
