"use client";

import { useEffect, useRef, useState } from "react";
import { userManager } from "@/lib/auth";

/** Where the identity provider sends the browser back to after signing in. */
export default function AuthCallbackPage() {
	const [error, setError] = useState("");
	// The code in the URL works once, and React runs effects twice in development.
	const started = useRef(false);

	useEffect(() => {
		if (started.current) return;
		started.current = true;
		userManager()
			?.signinRedirectCallback()
			.then((user) => {
				const from = typeof user.state === "string" ? user.state : "/";
				// A full load, so every component sees the signed-in user.
				window.location.replace(
					from.startsWith("/") && !from.startsWith("//") ? from : "/",
				);
			})
			.catch((e: Error) => setError(e.message));
	}, []);

	return (
		<p className="p-8">
			{error ? `Sign-in failed: ${error}` : "Signing you in…"}
		</p>
	);
}
