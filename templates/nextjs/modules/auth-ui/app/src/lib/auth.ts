import { UserManager } from "oidc-client-ts";

/**
 * Sign-in with any OpenID Connect provider (authorization code + PKCE, no secret in the browser).
 * Tokens stay in sessionStorage and are renewed with the refresh token. The issuer comes from
 * /runtime-config.js, so one image serves every environment.
 */
let manager: UserManager | null | undefined;

export function userManager(): UserManager | null {
	if (typeof window === "undefined") return null;
	if (manager === undefined) {
		const { issuer, clientId } = window.__KIT_CONFIG__?.oidc ?? {};
		manager =
			issuer && clientId
				? new UserManager({
						authority: issuer,
						client_id: clientId,
						redirect_uri: `${window.location.origin}/auth/callback`,
						post_logout_redirect_uri: window.location.origin,
						scope: "openid profile email",
					})
				: null;
	}
	return manager;
}

/** The signed-in user, renewed first if the access token has expired. */
export async function currentUser() {
	const oidc = userManager();
	const user = await oidc?.getUser();
	if (user?.expired) return oidc?.signinSilent().catch(() => null);
	return user;
}

/** Sent with every API call. */
export async function authHeaders(): Promise<Record<string, string>> {
	const user = await currentUser();
	return user ? { authorization: `Bearer ${user.access_token}` } : {};
}
