"""Verifies Keycloak access tokens (OpenID Connect) against the realm's public keys (JWKS). Nothing is
read from a token before its signature, issuer, expiry and (if set) audience are checked. Unset
KEYCLOAK_ISSUER means protected routes answer 503 (fail closed).

    @app.get("/things")
    async def things(user: Annotated[AuthUser, Depends(authenticated("admin"))]): ...
"""

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import asdict, dataclass, field
from typing import Annotated, Any

import jwt
from fastapi import Depends, FastAPI, HTTPException, Request

from ..config import env


@dataclass
class AuthUser:
    id: str
    email: str | None = None
    name: str | None = None
    # Realm roles plus the roles of the audience client.
    roles: list[str] = field(default_factory=list)


def to_user(payload: dict[str, Any], client_id: str | None = None) -> AuthUser:
    realm = (payload.get("realm_access") or {}).get("roles") or []
    resource = (
        ((payload.get("resource_access") or {}).get(client_id) or {}).get("roles") or []
        if client_id
        else []
    )
    return AuthUser(
        id=str(payload["sub"]),
        email=payload.get("email"),
        name=payload.get("name"),
        roles=sorted({*realm, *resource}),
    )


KeyGetter = Callable[[str], Awaitable[Any]]


class AuthService:
    def __init__(
        self,
        issuer: str | None,
        audience: str | None,
        key_getter: KeyGetter | None = None,
    ) -> None:
        self.issuer, self.audience = issuer, audience
        if key_getter is None and issuer:
            client = jwt.PyJWKClient(f"{issuer}/protocol/openid-connect/certs")

            async def key_getter(token: str) -> Any:
                # PyJWKClient does blocking network I/O (and caches the keys).
                return (
                    await asyncio.to_thread(client.get_signing_key_from_jwt, token)
                ).key

        self.key_getter = key_getter

    @property
    def enabled(self) -> bool:
        return bool(self.issuer and self.key_getter)

    async def verify(self, token: str) -> AuthUser:
        if not self.issuer or not self.key_getter:
            raise HTTPException(
                503, "Authentication is not configured (set KEYCLOAK_ISSUER)"
            )
        try:
            key = await self.key_getter(token)
            payload = jwt.decode(
                token,
                key,
                algorithms=["RS256", "ES256", "PS256"],
                issuer=self.issuer,
                audience=self.audience,
                options={"verify_aud": bool(self.audience), "require": ["exp", "sub"]},
            )
        except Exception:  # noqa: BLE001 - never leak why a token was refused
            raise HTTPException(401, "Invalid or expired token") from None
        return to_user(payload, self.audience)


def authenticated(*roles: str) -> Callable[..., Awaitable[AuthUser]]:
    """A dependency: a verified user, optionally one holding at least one of `roles`."""

    async def dependency(request: Request) -> AuthUser:
        scheme, _, token = request.headers.get("authorization", "").partition(" ")
        if scheme.lower() != "bearer" or not token:
            raise HTTPException(401, "Missing bearer token")
        auth: AuthService = request.app.state.auth
        user = await auth.verify(token)
        for hook in request.app.state.on_user:
            await hook(user)
        if roles and not any(role in user.roles for role in roles):
            raise HTTPException(403, "Missing a required role")
        return user

    return dependency


def install(app: FastAPI) -> None:
    app.state.auth = AuthService(env("KEYCLOAK_ISSUER"), env("KEYCLOAK_AUDIENCE"))
    # Called with each verified user (the users module stores them).
    app.state.on_user = []

    @app.get("/auth/me")
    async def me(
        user: Annotated[AuthUser, Depends(authenticated())],
    ) -> dict[str, Any]:
        """Who am I? Also the quickest way to check a Keycloak setup end to end."""
        return asdict(user)
