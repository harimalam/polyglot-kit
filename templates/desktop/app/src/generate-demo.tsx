import { useGenerate } from "@kit/features";
import { useState } from "react";

export function GenerateDemo() {
	const [prompt, setPrompt] = useState("hello from the desktop app");
	const generate = useGenerate();
	return (
		<section>
			<h2>AI demo</h2>
			<textarea
				aria-label="Prompt"
				rows={3}
				value={prompt}
				onChange={(e) => setPrompt(e.target.value)}
			/>
			<button
				type="button"
				disabled={generate.isPending || !prompt}
				onClick={() => generate.mutate({ prompt })}
			>
				Generate
			</button>
			{generate.data && (
				<pre>
					{generate.data.text} ({generate.data.model})
				</pre>
			)}
			{generate.error && (
				<p className="status-down">{generate.error.message}</p>
			)}
		</section>
	);
}
