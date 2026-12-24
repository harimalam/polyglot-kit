"use client";

import { useGenerate, useGenerateStream } from "@kit/features";
import { useState } from "react";

export function GenerateDemo() {
	const [prompt, setPrompt] = useState("hello from the web app");
	const generate = useGenerate();
	const stream = useGenerateStream();

	return (
		<div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-8">
			<h1 className="text-2xl font-semibold">AI demo (web)</h1>
			<p className="text-sm text-zinc-500">
				Uses the same hooks as the mobile app: <code>@kit/features</code> →{" "}
				<code>@kit/api-client</code> → NestJS BFF → gRPC AI service.
			</p>
			<textarea
				aria-label="Prompt"
				className="rounded-md border border-zinc-300 bg-transparent p-3"
				rows={3}
				value={prompt}
				onChange={(e) => setPrompt(e.target.value)}
			/>
			<div className="flex gap-2">
				<button
					type="button"
					className="rounded-md bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
					disabled={generate.isPending || !prompt}
					onClick={() => generate.mutate({ prompt })}
				>
					Generate
				</button>
				<button
					type="button"
					className="rounded-md border border-zinc-300 px-4 py-2 disabled:opacity-50"
					disabled={stream.isStreaming || !prompt}
					onClick={() => stream.start({ prompt })}
				>
					Stream
				</button>
				{stream.isStreaming && (
					<button
						type="button"
						className="px-4 py-2 underline"
						onClick={stream.cancel}
					>
						Cancel
					</button>
				)}
			</div>
			{generate.data && (
				<pre className="rounded-md bg-zinc-100 p-3 text-sm dark:bg-zinc-900">
					{generate.data.text} ({generate.data.model})
				</pre>
			)}
			{generate.error && (
				<p className="text-red-600">{generate.error.message}</p>
			)}
			{(stream.text || stream.isStreaming) && (
				<pre className="whitespace-pre-wrap rounded-md bg-zinc-100 p-3 text-sm dark:bg-zinc-900">
					{stream.text}
				</pre>
			)}
			{stream.error && <p className="text-red-600">{stream.error.message}</p>}
		</div>
	);
}
