import {
	ForbiddenException,
	ServiceUnavailableException,
	UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { NestNodeApplication } from "@nestjs/platform-node"; // kit:ai-service
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import {
	AuthGuard,
	AuthService,
	PaidRouteGuard,
	toUser,
} from "./auth.module.js";

const ISSUER = "https://auth.example.test/realms/kit";

async function setup() {
	const { publicKey, privateKey } = await generateKeyPair("RS256");
	const jwk = { ...(await exportJWK(publicKey)), alg: "RS256", use: "sig" };
	const keys = createLocalJWKSet({ keys: [jwk] });
	const sign = (
		claims: Record<string, unknown>,
		opts: { exp?: string; iss?: string; aud?: string } = {},
	) =>
		new SignJWT(claims)
			.setProtectedHeader({ alg: "RS256" })
			.setSubject("user-1")
			.setIssuer(opts.iss ?? ISSUER)
			.setAudience(opts.aud ?? "kit-api")
			.setIssuedAt()
			.setExpirationTime(opts.exp ?? "5m")
			.sign(privateKey);
	const service = new AuthService(
		{ issuer: ISSUER, audience: "kit-api" },
		keys,
	);
	return { service, sign };
}

const ctx = (authorization?: string, roles?: string[]) => {
	const request: {
		headers: Record<string, string | undefined>;
		user?: unknown;
	} = {
		headers: { authorization },
	};
	const reflector = { getAllAndOverride: () => roles } as unknown as Reflector;
	return {
		request,
		reflector,
		context: {
			switchToHttp: () => ({ getRequest: () => request }),
			getHandler: () => undefined,
			getClass: () => undefined,
		} as never,
	};
};

describe("AuthService", () => {
	it("accepts a valid token and maps roles", async () => {
		const { service, sign } = await setup();
		const token = await sign({
			email: "a@example.test",
			realm_access: { roles: ["user"] },
			resource_access: { "kit-api": { roles: ["admin"] } },
		});
		await expect(service.verify(token)).resolves.toEqual({
			id: "user-1",
			email: "a@example.test",
			name: undefined,
			roles: ["user", "admin"],
		});
	});

	it.each([
		["expired", { exp: "-1m" }],
		["wrong issuer", { iss: "https://evil.example.test/realms/kit" }],
		["wrong audience", { aud: "someone-else" }],
	])("rejects a token that is %s", async (_name, opts) => {
		const { service, sign } = await setup();
		await expect(service.verify(await sign({}, opts))).rejects.toBeInstanceOf(
			UnauthorizedException,
		);
	});

	it("rejects a token signed with another key", async () => {
		const { service } = await setup();
		const other = await setup();
		await expect(service.verify(await other.sign({}))).rejects.toBeInstanceOf(
			UnauthorizedException,
		);
	});

	it("fails closed with 503 when no issuer is configured", async () => {
		const service = new AuthService({}, null);
		expect(service.enabled).toBe(false);
		await expect(service.verify("x")).rejects.toBeInstanceOf(
			ServiceUnavailableException,
		);
	});
});

describe("AuthGuard", () => {
	it("requires a bearer token", async () => {
		const { service } = await setup();
		const { context, reflector } = ctx(undefined);
		await expect(
			new AuthGuard(service, reflector).canActivate(context),
		).rejects.toBeInstanceOf(UnauthorizedException);
	});

	it("attaches the user, and enforces roles", async () => {
		const { service, sign } = await setup();
		const token = await sign({ realm_access: { roles: ["user"] } });
		const ok = ctx(`Bearer ${token}`, ["user"]);
		await expect(
			new AuthGuard(service, ok.reflector).canActivate(ok.context),
		).resolves.toBe(true);
		expect(ok.request.user).toMatchObject({ id: "user-1", roles: ["user"] });

		const denied = ctx(`Bearer ${token}`, ["admin"]);
		await expect(
			new AuthGuard(service, denied.reflector).canActivate(denied.context),
		).rejects.toBeInstanceOf(ForbiddenException);
	});
});

describe("toUser", () => {
	it("ignores client roles when no audience is set", () => {
		expect(
			toUser({ sub: "s", resource_access: { x: { roles: ["r"] } } }).roles,
		).toEqual([]);
	});
});

describe("PaidRouteGuard", () => {
	const guard = (env: Record<string, unknown>) =>
		new PaidRouteGuard(
			{ canActivate: async () => false } as never,
			{ get: (key: string) => env[key] } as never,
		).canActivate({} as never);

	it("asks for sign-in in production, or when told to", async () => {
		expect(guard({ NODE_ENV: "development" })).toBe(true);
		await expect(guard({ NODE_ENV: "production" })).resolves.toBe(false);
		await expect(
			guard({ NODE_ENV: "development", AI_REQUIRE_AUTH: true }),
		).resolves.toBe(false);
		expect(guard({ NODE_ENV: "production", AI_REQUIRE_AUTH: false })).toBe(
			true,
		);
	});
});

describe("key lookup", () => {
	it("answers 503, not 401, when the provider cannot be reached", async () => {
		const { sign } = await setup();
		const service = new AuthService({ issuer: ISSUER }, async () => {
			throw new TypeError("fetch failed");
		});
		await expect(service.verify(await sign({}))).rejects.toBeInstanceOf(
			ServiceUnavailableException,
		);
	});
});

// kit:begin ai-service
describe("the AI routes as deployed", () => {
	it("refuse anonymous callers when the stack passes AI_REQUIRE_AUTH empty", async () => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("AI_REQUIRE_AUTH", "");
		vi.resetModules(); // the environment is read when the module is imported
		const { AppModule } = await import("../app.module.js");
		const { Test } = await import("@nestjs/testing");
		const { NodeAdapter } = await import("@nestjs/platform-node");
		const module = await Test.createTestingModule({
			imports: [AppModule],
		}).compile();
		const app = module.createNestApplication<NestNodeApplication>(
			new NodeAdapter(),
		);
		await app.init();
		const res = await app.inject({
			method: "POST",
			url: "/ai/generate",
			payload: { prompt: "hi" },
		});
		expect(res.statusCode).toBe(401);
		await app.close();
		vi.unstubAllEnvs();
	}, 30_000); // loads the whole app, which is slow on a busy CI runner
});
// kit:end ai-service
