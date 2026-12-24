"use client";

import { useEffect, useState } from "react";
import { resolveApiUrl } from "@/lib/api";
import { authHeaders, currentUser, userManager } from "@/lib/auth";

/** Sign in / out, and proof that the API accepts the token (GET /auth/me). Restyle or replace it. */
export function AuthStatus() {
	const [name, setName] = useState<string | null>();
	const [api, setApi] = useState("");

	useEffect(() => {
		void (async () => {
			const user = await currentUser();
			setName(user?.profile.preferred_username ?? user?.profile.sub ?? null);
			if (!user) return;
			const res = await fetch(`${resolveApiUrl()}/auth/me`, {
				headers: await authHeaders(),
			}).catch(() => undefined);
			setApi(
				res?.ok
					? "API accepts your token"
					: `API: ${res?.status ?? "unreachable"}`,
			);
		})();
	}, []);

	const signIn = () =>
		userManager()
			?.signinRedirect({ state: window.location.pathname })
			.catch((error: Error) => setApi(`Sign-in failed: ${error.message}`));

	if (name === undefined) return null;
	return (
		<div className="flex items-center justify-end gap-3 p-3 text-sm">
			<span role="status">{api}</span>
			{name ? (
				<>
					<span>Signed in as {name}</span>
					<button
						type="button"
						className="underline"
						onClick={() => void userManager()?.signoutRedirect()}
					>
						Sign out
					</button>
				</>
			) : (
				<button
					type="button"
					className="underline"
					onClick={() => void signIn()}
				>
					Sign in
				</button>
			)}
		</div>
	);
}
