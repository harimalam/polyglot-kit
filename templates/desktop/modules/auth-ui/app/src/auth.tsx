import { useEffect, useState } from "react";
import { API_URL } from "./lib/api";

/** Provided by the Electron preload; the sign-in itself runs in the main process. */
interface DesktopAuth {
	login(): Promise<string>;
	logout(): Promise<void>;
	token(): Promise<string | undefined>;
	user(): Promise<string | undefined>;
}

const bridge = () =>
	(window as unknown as { desktop?: { auth?: DesktopAuth } }).desktop?.auth;

/** Sent with every API call. */
export async function authHeaders(): Promise<Record<string, string>> {
	const token = await bridge()?.token();
	return token ? { authorization: `Bearer ${token}` } : {};
}

/** Sign in / out, and proof that the API accepts the token (GET /auth/me). */
export function AuthStatus() {
	const auth = bridge();
	const [name, setName] = useState<string>();
	const [status, setStatus] = useState("");

	useEffect(() => {
		void bridge()?.user().then(setName);
	}, []);

	useEffect(() => {
		if (!name) return setStatus("");
		void (async () => {
			const res = await fetch(`${API_URL}/auth/me`, {
				headers: await authHeaders(),
			}).catch(() => undefined);
			setStatus(
				res?.ok
					? "API accepts your token"
					: `API: ${res?.status ?? "unreachable"}`,
			);
		})();
	}, [name]);

	if (!auth) return null;
	const signIn = async () => {
		setStatus("Finish signing in in your browser…");
		try {
			setName(await auth.login());
		} catch (error) {
			setStatus(`Sign-in failed: ${(error as Error).message}`);
		}
	};
	return (
		<p>
			{name ? `Signed in as ${name}. ` : ""}
			{status}{" "}
			<button
				type="button"
				onClick={() =>
					name
						? void auth.logout().then(() => setName(undefined))
						: void signIn()
				}
			>
				{name ? "Sign out" : "Sign in"}
			</button>
		</p>
	);
}
