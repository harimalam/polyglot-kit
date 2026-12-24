import type { GenerateStreamRequest } from "@kit/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApiClient } from "./api-client-context";

/** Streaming completion: `text` grows as chunks arrive; `cancel()` aborts the request. */
export function useGenerateStream() {
	const client = useApiClient();
	const [text, setText] = useState("");
	const [isStreaming, setIsStreaming] = useState(false);
	const [error, setError] = useState<Error | null>(null);
	const abortRef = useRef<AbortController | null>(null);

	const cancel = useCallback(() => abortRef.current?.abort(), []);

	const start = useCallback(
		async (input: GenerateStreamRequest) => {
			abortRef.current?.abort();
			const controller = new AbortController();
			abortRef.current = controller;
			setText("");
			setError(null);
			setIsStreaming(true);
			try {
				for await (const chunk of client.generateStream(input, {
					signal: controller.signal,
				})) {
					if (chunk.delta) {
						setText((prev) => prev + chunk.delta);
					}
				}
			} catch (e) {
				if (!controller.signal.aborted) {
					setError(e instanceof Error ? e : new Error(String(e)));
				}
			} finally {
				if (abortRef.current === controller) setIsStreaming(false);
			}
		},
		[client],
	);

	// Abort on unmount so a paid model call doesn't keep running for nobody.
	useEffect(() => () => abortRef.current?.abort(), []);

	return { text, isStreaming, error, start, cancel };
}
