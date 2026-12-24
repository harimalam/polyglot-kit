import type { IncomingMessage, ServerResponse } from "node:http";
import { Logger } from "@nestjs/common";

const logger = new Logger("HTTP");
// Probes run every few seconds; logging them would drown the real traffic.
const QUIET = new Set(["/healthz", "/readyz"]);

/** One log line per finished request: method, path (no query string), status, duration, request id. */
export function accessLog(
	req: IncomingMessage & { id?: string },
	res: ServerResponse,
	next: () => void,
) {
	const started = performance.now();
	res.on("finish", () => {
		const path = (req.url ?? "").split("?")[0] ?? "";
		if (QUIET.has(path)) return;
		const ms = Math.round(performance.now() - started);
		logger.log(`${req.method} ${path} ${res.statusCode} ${ms}ms id=${req.id}`);
	});
	next();
}
