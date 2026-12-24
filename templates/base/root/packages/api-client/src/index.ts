// kit:begin ai
import {
	type GenerateRequest,
	GenerateRequestSchema,
	type GenerateResponse,
	GenerateResponseSchema,
	type GenerateStreamRequest,
	GenerateStreamRequestSchema,
	type GenerateStreamResponse,
	GenerateStreamResponseSchema,
} from "@kit/contracts";
// kit:end ai

export class ApiError extends Error {
	readonly status: number;
	readonly body?: unknown;

	constructor(status: number, message: string, body?: unknown) {
		super(message);
		this.name = "ApiError";
		this.status = status;
		this.body = body;
	}
}

export interface ApiClientOptions {
	/** e.g. http://localhost:3001 (no trailing slash needed). */
	baseUrl: string;
	/**
	 * Inject a fetch implementation. Required on React Native for streaming:
	 * pass `fetch` from `expo/fetch` (the global RN fetch cannot stream bodies).
	 */
	fetch?: typeof globalThis.fetch;
	/** Extra headers per request, e.g. `() => ({ authorization: "Bearer …" })`. */
	headers?: () => Record<string, string> | Promise<Record<string, string>>;
}

export interface RequestOptions {
	signal?: AbortSignal;
}

export function createApiClient(options: ApiClientOptions) {
	const baseUrl = options.baseUrl.replace(/\/+$/, "");
	const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);

	async function post(
		path: string,
		body: unknown,
		signal?: AbortSignal,
	): Promise<Response> {
		const extra = (await options.headers?.()) ?? {};
		const res = await doFetch(`${baseUrl}${path}`, {
			method: "POST",
			headers: { "content-type": "application/json", ...extra },
			body: JSON.stringify(body),
			signal,
		});
		if (!res.ok) {
			const text = await res.text().catch(() => "");
			let parsed: unknown = text;
			try {
				parsed = JSON.parse(text);
			} catch {}
			throw new ApiError(res.status, `Request failed (${res.status})`, parsed);
		}
		return res;
	}

	return {
		/** POST JSON and return the raw Response (throws ApiError on a non-2xx status). */
		post,
		// kit:begin ai
		async generate(
			input: GenerateRequest,
			{ signal }: RequestOptions = {},
		): Promise<GenerateResponse> {
			const body = GenerateRequestSchema.parse(input);
			const res = await post("/ai/generate", body, signal);
			return GenerateResponseSchema.parse(await res.json());
		},

		/** Yields chunks as the server produces them (NDJSON over a streamed body). */
		async *generateStream(
			input: GenerateStreamRequest,
			{ signal }: RequestOptions = {},
		): AsyncGenerator<GenerateStreamResponse> {
			const body = GenerateStreamRequestSchema.parse(input);
			const res = await post("/ai/generate/stream", body, signal);
			let done = false;
			for await (const line of readLines(res)) {
				const chunk = GenerateStreamResponseSchema.parse(JSON.parse(line));
				done ||= chunk.done;
				yield chunk;
			}
			// A server that fails mid-answer can only stop writing: do not pass that off as complete.
			if (!done) throw new ApiError(502, "The answer was cut off");
		},
		// kit:end ai
	};
}

export type ApiClient = ReturnType<typeof createApiClient>;

// kit:begin ai
async function* readLines(res: Response): AsyncGenerator<string> {
	// Runtimes without a streamable body degrade to "all at once" instead of failing.
	if (!res.body) {
		for (const line of (await res.text()).split("\n")) {
			if (line.trim()) yield line;
		}
		return;
	}
	const reader = res.body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			buffer += decoder.decode(value, { stream: true });
			let newline = buffer.indexOf("\n");
			while (newline !== -1) {
				const line = buffer.slice(0, newline).trim();
				buffer = buffer.slice(newline + 1);
				if (line) yield line;
				newline = buffer.indexOf("\n");
			}
		}
		if (buffer.trim()) yield buffer.trim();
	} finally {
		reader.releaseLock();
	}
}
// kit:end ai
