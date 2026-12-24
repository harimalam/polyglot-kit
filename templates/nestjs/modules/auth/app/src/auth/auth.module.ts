import {
	applyDecorators,
	type CanActivate,
	Controller,
	createParamDecorator,
	type ExecutionContext,
	ForbiddenException,
	Get,
	Inject,
	Injectable,
	Logger,
	Module,
	Optional, // kit:users
	ServiceUnavailableException,
	SetMetadata,
	UnauthorizedException,
	UseGuards,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import {
	createRemoteJWKSet,
	errors,
	type JWTPayload,
	type JWTVerifyGetKey,
	jwtVerify,
} from "jose";
import type { Env } from "../config/env.js";
import { UsersModule, UsersService } from "../users/users.module.js"; // kit:users

export interface AuthUser {
	id: string;
	email?: string;
	name?: string;
	/** Realm roles plus the roles of the audience client. */
	roles: string[];
}

export const JWKS = Symbol("JWKS");
export const AUTH_OPTIONS = Symbol("AUTH_OPTIONS");
export interface AuthOptions {
	issuer?: string;
	audience?: string;
}

/**
 * Verifies Keycloak access tokens against the realm's public keys (JWKS). Nothing is ever read
 * from the token before the signature, issuer, expiry and (if set) audience are checked.
 */
@Injectable()
export class AuthService {
	private readonly logger = new Logger(AuthService.name);

	constructor(
		@Inject(AUTH_OPTIONS) private readonly options: AuthOptions,
		@Inject(JWKS) private readonly keys: JWTVerifyGetKey | null,
		@Optional() private readonly users?: UsersService, // kit:users
	) {}

	get enabled() {
		return Boolean(this.options.issuer && this.keys);
	}

	async verify(token: string): Promise<AuthUser> {
		if (!this.options.issuer || !this.keys) {
			throw new ServiceUnavailableException(
				"Authentication is not configured (set KEYCLOAK_ISSUER)",
			);
		}
		let payload: JWTPayload;
		try {
			({ payload } = await jwtVerify(token, this.keys, {
				issuer: this.options.issuer,
				audience: this.options.audience,
				algorithms: ["RS256", "ES256", "PS256"],
				requiredClaims: ["exp", "sub"],
			}));
		} catch (error) {
			// The provider being unreachable is not the user's fault: a 401 would sign them out.
			if (!isTokenProblem(error)) {
				this.logger.error(`Could not fetch the signing keys: ${error}`);
				throw new ServiceUnavailableException(
					"Sign-in is temporarily unavailable",
				);
			}
			throw new UnauthorizedException("Invalid or expired token");
		}
		const user = toUser(payload, this.options.audience);
		await this.users?.sync(user); // kit:users
		return user;
	}
}

/** jose's own errors are about the token, except a timeout or a bad answer while fetching keys. */
function isTokenProblem(error: unknown): boolean {
	return (
		error instanceof errors.JOSEError &&
		error.code !== "ERR_JWKS_TIMEOUT" &&
		error.code !== "ERR_JOSE_GENERIC"
	);
}

/** The realm's keys, located through OpenID discovery so that any provider works. */
export function discoveredKeys(issuer: string): JWTVerifyGetKey {
	let keys: Promise<JWTVerifyGetKey> | undefined;
	const load = async () => {
		const url = `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;
		const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
		if (!res.ok) throw new Error(`${url} answered ${res.status}`);
		const { jwks_uri } = (await res.json()) as { jwks_uri: string };
		return createRemoteJWKSet(new URL(jwks_uri));
	};
	return async (header, token) => {
		keys ??= load().catch((error) => {
			keys = undefined; // try again on the next request
			throw error;
		});
		return (await keys)(header, token);
	};
}

export function toUser(payload: JWTPayload, clientId?: string): AuthUser {
	const realm =
		(payload.realm_access as { roles?: string[] } | undefined)?.roles ?? [];
	const resource = clientId
		? ((
				payload.resource_access as
					| Record<string, { roles?: string[] }>
					| undefined
			)?.[clientId]?.roles ?? [])
		: [];
	return {
		id: String(payload.sub),
		email: payload.email as string | undefined,
		name: payload.name as string | undefined,
		roles: [...new Set([...realm, ...resource])],
	};
}

const ROLES = "kit:roles";

@Injectable()
export class AuthGuard implements CanActivate {
	constructor(
		private readonly auth: AuthService,
		private readonly reflector: Reflector,
	) {}

	async canActivate(context: ExecutionContext): Promise<boolean> {
		const request = context.switchToHttp().getRequest<{
			headers: Record<string, string | undefined>;
			user?: AuthUser;
		}>();
		const header = request.headers.authorization ?? "";
		const [scheme, token] = header.split(" ");
		if (scheme?.toLowerCase() !== "bearer" || !token) {
			throw new UnauthorizedException("Missing bearer token");
		}
		const user = await this.auth.verify(token);
		const required = this.reflector.getAllAndOverride<string[] | undefined>(
			ROLES,
			[context.getHandler(), context.getClass()],
		);
		if (
			required?.length &&
			!required.some((role) => user.roles.includes(role))
		) {
			throw new ForbiddenException("Missing a required role");
		}
		request.user = user;
		return true;
	}
}

/**
 * For routes that cost money (AI): a signed-in user is required in production, or whenever
 * AI_REQUIRE_AUTH says so. Local development stays open.
 */
@Injectable()
export class PaidRouteGuard implements CanActivate {
	constructor(
		private readonly auth: AuthGuard,
		private readonly config: ConfigService<Env, true>,
	) {}

	canActivate(context: ExecutionContext) {
		const required =
			this.config.get("AI_REQUIRE_AUTH") ??
			this.config.get("NODE_ENV") === "production";
		return required ? this.auth.canActivate(context) : true;
	}
}

/** Protect a route or controller. Optionally require one of the given roles. */
export const Authenticated = (...roles: string[]) =>
	applyDecorators(SetMetadata(ROLES, roles), UseGuards(AuthGuard));

/** The verified user of the current request (only on routes using @Authenticated()). */
export const CurrentUser = createParamDecorator(
	(_data: unknown, context: ExecutionContext): AuthUser =>
		context.switchToHttp().getRequest<{ user: AuthUser }>().user,
);

@Controller("auth")
export class AuthController {
	/** Who am I? Also the quickest way to check a Keycloak setup end to end. */
	@Get("me")
	@Authenticated()
	me(@CurrentUser() user: AuthUser) {
		return user;
	}
}

@Module({
	imports: [UsersModule], // kit:users
	controllers: [AuthController],
	providers: [
		{
			provide: AUTH_OPTIONS,
			inject: [ConfigService],
			useFactory: (config: ConfigService<Env, true>): AuthOptions => ({
				issuer: config.get("KEYCLOAK_ISSUER"),
				audience: config.get("KEYCLOAK_AUDIENCE"),
			}),
		},
		{
			provide: JWKS,
			inject: [AUTH_OPTIONS],
			useFactory: (options: AuthOptions): JWTVerifyGetKey | null =>
				options.issuer ? discoveredKeys(options.issuer) : null,
		},
		AuthService,
		AuthGuard,
		PaidRouteGuard,
	],
	exports: [AuthService, AuthGuard, PaidRouteGuard],
})
export class AuthModule {}
