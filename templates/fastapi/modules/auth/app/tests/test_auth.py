import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from api_app.app import create_app
from api_app.auth import AuthService, to_user

ISSUER = "https://auth.example.com/realms/kit"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


async def keys(_token: str):
    return KEY.public_key()


def token(**claims) -> str:
    payload = {
        "sub": "u1",
        "iss": ISSUER,
        "aud": "kit-api",
        "exp": int(time.time()) + 300,
        "email": "a@b.c",
        "realm_access": {"roles": ["user"]},
        "resource_access": {"kit-api": {"roles": ["admin"]}},
        **claims,
    }
    return jwt.encode(payload, KEY, algorithm="RS256")


@pytest.fixture
def client() -> TestClient:
    app = create_app()
    app.state.auth = AuthService(ISSUER, "kit-api", keys)
    return TestClient(app)


def bearer(value: str) -> dict[str, str]:
    return {"authorization": f"Bearer {value}"}


def test_roles_combine_realm_and_client():
    user = to_user(
        {
            "sub": "u",
            "realm_access": {"roles": ["a"]},
            "resource_access": {"c": {"roles": ["b"]}},
        },
        "c",
    )
    assert user.roles == ["a", "b"]


def test_me_returns_the_verified_user(client):
    res = client.get("/auth/me", headers=bearer(token()))
    assert res.status_code == 200
    assert res.json() == {
        "id": "u1",
        "email": "a@b.c",
        "name": None,
        "roles": ["admin", "user"],
    }


def test_missing_token_is_401(client):
    assert client.get("/auth/me").status_code == 401


@pytest.mark.parametrize(
    "bad",
    [
        {"exp": 1},
        {"iss": "https://evil.example"},
        {"aud": "someone-else"},
    ],
)
def test_bad_claims_are_401(client, bad):
    assert client.get("/auth/me", headers=bearer(token(**bad))).status_code == 401


def test_a_token_signed_by_another_key_is_401(client):
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    forged = jwt.encode(
        {"sub": "u", "iss": ISSUER, "aud": "kit-api", "exp": int(time.time()) + 60},
        other,
        algorithm="RS256",
    )
    assert client.get("/auth/me", headers=bearer(forged)).status_code == 401


def test_unconfigured_auth_fails_closed(monkeypatch):
    monkeypatch.delenv("KEYCLOAK_ISSUER", raising=False)
    res = TestClient(create_app()).get("/auth/me", headers=bearer("anything"))
    assert res.status_code == 503


# kit:begin ai
def test_ai_routes_need_sign_in_only_in_production(monkeypatch, client):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("AI_REQUIRE_AUTH", raising=False)
    monkeypatch.setenv("NODE_ENV", "production")
    body = {"prompt": "hi"}
    assert client.post("/ai/generate", json=body).status_code == 401
    assert client.post("/ai/generate", json=body, headers=bearer(token())).status_code == 200
    monkeypatch.setenv("NODE_ENV", "development")
    assert client.post("/ai/generate", json=body).status_code == 200


# kit:end ai
def test_an_unreachable_provider_is_a_503_not_a_sign_out(client):
    async def down(_: str):
        raise OSError("connection refused")

    client.app.state.auth = AuthService(ISSUER, "kit-api", down)
    assert client.get("/auth/me", headers=bearer(token())).status_code == 503
