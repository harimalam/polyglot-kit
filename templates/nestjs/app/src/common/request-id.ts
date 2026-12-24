import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

const SAFE = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Gives every request an id, echoed in the `x-request-id` response header so a user report can be
 * matched to a log line. A client-supplied id is kept only if it is short and harmless, so
 * callers cannot inject newlines or huge values into logs.
 */
export function requestId(
	req: IncomingMessage & { id?: string },
	res: ServerResponse,
	next: () => void,
) {
	const incoming = req.headers["x-request-id"];
	const id =
		typeof incoming === "string" && SAFE.test(incoming)
			? incoming
			: randomUUID();
	req.id = id;
	res.setHeader("x-request-id", id);
	next();
}
