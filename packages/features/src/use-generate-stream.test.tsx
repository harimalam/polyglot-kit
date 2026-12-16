import type { ApiClient } from "@kit/api-client";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { ApiClientProvider } from "./api-client-context";
import { useGenerateStream } from "./use-generate-stream";

function wrapperFor(client: Partial<ApiClient>) {
	return ({ children }: { children: ReactNode }) => (
		<ApiClientProvider client={client as ApiClient}>
			{children}
		</ApiClientProvider>
	);
}

describe("useGenerateStream", () => {
	it("concatenates deltas exactly and finishes", async () => {
		const client = {
			async *generateStream() {
				yield { delta: "Hello ", done: false };
				yield { delta: "world", done: false };
				yield { delta: "", done: true };
			},
		};
		const { result } = renderHook(() => useGenerateStream(), {
			wrapper: wrapperFor(client),
		});
		await act(() => result.current.start({ prompt: "x" }));
		expect(result.current.text).toBe("Hello world");
		expect(result.current.isStreaming).toBe(false);
		expect(result.current.error).toBeNull();
	});

	it("surfaces errors", async () => {
		const client = {
			// biome-ignore lint/correctness/useYield: error-before-first-chunk case
			async *generateStream() {
				throw new Error("boom");
			},
		};
		const { result } = renderHook(() => useGenerateStream(), {
			wrapper: wrapperFor(client),
		});
		await act(() => result.current.start({ prompt: "x" }));
		expect(result.current.error?.message).toBe("boom");
		expect(result.current.isStreaming).toBe(false);
	});

	it("cancel() aborts the signal and does not report an error", async () => {
		let signal: AbortSignal | undefined;
		const client = {
			async *generateStream(_i: unknown, opts?: { signal?: AbortSignal }) {
				signal = opts?.signal;
				await new Promise((_r, reject) =>
					opts?.signal?.addEventListener("abort", () =>
						reject(new Error("aborted")),
					),
				);
				yield { delta: "never", done: true };
			},
		};
		const { result } = renderHook(() => useGenerateStream(), {
			wrapper: wrapperFor(client),
		});
		let p: Promise<void> | undefined;
		act(() => {
			p = result.current.start({ prompt: "x" });
		});
		await waitFor(() => expect(result.current.isStreaming).toBe(true));
		act(() => result.current.cancel());
		await act(async () => {
			await p;
		});
		expect(signal?.aborted).toBe(true);
		expect(result.current.error).toBeNull();
		expect(result.current.isStreaming).toBe(false);
	});

	it("aborts an in-flight stream on unmount", async () => {
		let signal: AbortSignal | undefined;
		const client = {
			async *generateStream(_i: unknown, opts?: { signal?: AbortSignal }) {
				signal = opts?.signal;
				await new Promise(() => {});
				yield { delta: "", done: true };
			},
		};
		const { result, unmount } = renderHook(() => useGenerateStream(), {
			wrapper: wrapperFor(client),
		});
		act(() => {
			void result.current.start({ prompt: "x" });
		});
		await waitFor(() => expect(signal).toBeDefined());
		unmount();
		expect(signal?.aborted).toBe(true);
	});
});
