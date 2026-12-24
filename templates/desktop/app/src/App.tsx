import { useQuery } from "@tanstack/react-query";
import { AuthStatus } from "./auth"; // kit:auth-ui
import { GenerateDemo } from "./generate-demo"; // kit:ai
import { API_URL } from "./lib/api";
import { detectShell } from "./lib/shell";

/** Calls the BFF's liveness endpoint so you can see the desktop app reaches the API (CORS included). */
function ApiStatus() {
	const { data, error, isPending } = useQuery({
		queryKey: ["healthz"],
		queryFn: async () => {
			const res = await fetch(`${API_URL}/healthz`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return (await res.json()) as { status: string };
		},
		refetchInterval: 10_000,
	});
	return (
		<p>
			API {API_URL}:{" "}
			{isPending ? (
				"checking…"
			) : error ? (
				<strong className="status-down">unreachable ({error.message})</strong>
			) : (
				<strong className="status-up">{data.status}</strong>
			)}
		</p>
	);
}

export function App() {
	return (
		<main>
			<h1>Kit Desktop</h1>
			<p>Shell: {detectShell()}</p>
			<ApiStatus />
			<AuthStatus /> {/* kit:auth-ui */}
			<GenerateDemo /> {/* kit:ai */}
		</main>
	);
}
