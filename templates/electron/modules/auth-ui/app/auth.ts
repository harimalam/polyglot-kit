import { createServer } from "node:http";
import { ipcMain, shell } from "electron";
import * as oidc from "openid-client";

/**
 * Desktop sign-in as RFC 8252 describes it: the system browser does the login, the result comes back
 * to a one-time server on 127.0.0.1, and the tokens stay in this process. The page only ever gets
 * the access token.
 *
 * shortcut: tokens are kept in memory, so the app asks again after a restart; store the refresh
 * token with safeStorage if that is too often.
 */

// Set when the app is built (vite.electron.config.ts).
declare const __OIDC_ISSUER__: string;
declare const __OIDC_CLIENT_ID__: string;

interface Session {
	access: string;
	refresh?: string;
	id?: string;
	name: string;
	expiresAt: number;
}

let session: Session | undefined;
let configuration: Promise<oidc.Configuration> | undefined;

function discover() {
	const issuer = new URL(__OIDC_ISSUER__);
	// Plain HTTP only for a provider on this machine.
	const local = ["localhost", "127.0.0.1"].includes(issuer.hostname);
	configuration ??= oidc
		.discovery(issuer, __OIDC_CLIENT_ID__, undefined, oidc.None(), {
			execute: local ? [oidc.allowInsecureRequests] : [],
		})
		.catch((error) => {
			configuration = undefined;
			throw error;
		});
	return configuration;
}

function keep(
	tokens: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers,
) {
	const claims = tokens.claims();
	session = {
		access: tokens.access_token,
		refresh: tokens.refresh_token ?? session?.refresh,
		id: tokens.id_token ?? session?.id,
		name: String(
			claims?.preferred_username ?? claims?.sub ?? session?.name ?? "",
		),
		expiresAt: Date.now() + (tokens.expiresIn() ?? 60) * 1000,
	};
	return session.name;
}

async function login() {
	const config = await discover();
	const verifier = oidc.randomPKCECodeVerifier();
	const state = oidc.randomState();
	const server = createServer();
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	const { port } = server.address() as { port: number };
	const redirect = `http://127.0.0.1:${port}/callback`;
	try {
		const callback = new Promise<URL>((resolve, reject) => {
			setTimeout(() => reject(new Error("Timed out")), 5 * 60_000).unref();
			server.on("request", (request, response) => {
				const url = new URL(request.url ?? "/", redirect);
				if (url.pathname !== "/callback")
					return void response.writeHead(404).end();
				response
					.writeHead(200, { "content-type": "text/plain; charset=utf-8" })
					.end("You can close this window and return to the app.");
				resolve(url);
			});
		});
		const url = oidc.buildAuthorizationUrl(config, {
			redirect_uri: redirect,
			scope: "openid profile email",
			state,
			code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
			code_challenge_method: "S256",
		});
		await shell.openExternal(url.href);
		return keep(
			await oidc.authorizationCodeGrant(config, await callback, {
				pkceCodeVerifier: verifier,
				expectedState: state,
			}),
		);
	} finally {
		server.close();
		server.closeAllConnections();
	}
}

async function token() {
	if (session && session.expiresAt - Date.now() < 30_000) {
		try {
			if (!session.refresh) throw new Error("expired");
			keep(await oidc.refreshTokenGrant(await discover(), session.refresh));
		} catch (error) {
			// Only a refused or missing refresh token ends the session; being offline does not.
			if (
				!session.refresh ||
				(error instanceof oidc.ResponseBodyError &&
					error.error === "invalid_grant")
			)
				session = undefined;
		}
	}
	return session?.access;
}

async function logout() {
	const id = session?.id;
	session = undefined;
	if (!id) return;
	const url = oidc.buildEndSessionUrl(await discover(), { id_token_hint: id });
	await shell.openExternal(url.href);
}

/** Answers the preload's `desktop.auth`, only for the app's own pages (`appUrl` is their prefix). */
export function registerAuth(appUrl: string) {
	const handlers = {
		"auth:login": login,
		"auth:logout": logout,
		"auth:token": token,
		"auth:user": async () => session?.name,
	};
	for (const [channel, handler] of Object.entries(handlers)) {
		ipcMain.handle(channel, (event) => {
			if (!event.senderFrame?.url.startsWith(appUrl)) {
				throw new Error("Refused");
			}
			return handler();
		});
	}
}
