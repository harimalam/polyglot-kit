import pytest
from fastapi.testclient import TestClient

from api_app.app import create_app


def client(**kwargs):
    return TestClient(create_app(), **kwargs)


def test_liveness_and_hello():
    c = client()
    assert c.get("/healthz").json() == {"status": "ok"}
    assert c.get("/").text == "Hello World!"


def test_readiness_follows_registered_checks():
    app = create_app()
    c = TestClient(app)
    assert c.get("/readyz").json()["status"] == "ok"

    async def down() -> str:
        return "down"

    app.state.checks["probe"] = down
    res = c.get("/readyz")
    assert res.status_code == 503
    assert res.json()["status"] == "unavailable"
    assert res.json()["checks"]["probe"] == "down"
    assert (
        c.get("/healthz").status_code == 200
    )  # liveness never depends on a dependency


def test_a_check_that_raises_counts_as_down():
    app = create_app()

    async def boom() -> str:
        raise RuntimeError("nope")

    app.state.checks["probe"] = boom
    assert TestClient(app).get("/readyz").json()["checks"]["probe"] == "down"


def test_errors_use_the_shared_body():
    res = client().get("/missing")
    assert res.status_code == 404
    assert res.json() == {
        "statusCode": 404,
        "message": "Not Found",
        "error": "Not Found",
    }


def test_unhandled_errors_are_500_without_details():
    app = create_app()

    @app.get("/boom")
    async def boom() -> None:
        raise RuntimeError("secret detail")

    res = TestClient(app, raise_server_exceptions=False).get("/boom")
    assert res.status_code == 500
    assert res.json() == {
        "statusCode": 500,
        "message": "Internal Server Error",
        "error": "Internal Server Error",
    }


def test_request_id_is_echoed_or_generated():
    c = client()
    assert (
        c.get("/healthz", headers={"x-request-id": "abc"}).headers["x-request-id"]
        == "abc"
    )
    assert len(c.get("/healthz").headers["x-request-id"]) == 36


def test_cors_allows_the_configured_origin(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "https://app.example.com")
    res = TestClient(create_app()).get(
        "/healthz", headers={"origin": "https://app.example.com"}
    )
    assert res.headers["access-control-allow-origin"] == "https://app.example.com"
    other = TestClient(create_app()).get(
        "/healthz", headers={"origin": "https://evil.example"}
    )
    assert "access-control-allow-origin" not in other.headers


def test_rate_limit_answers_429_but_never_for_health_checks(monkeypatch):
    monkeypatch.setenv("THROTTLE_LIMIT", "2")
    c = client()
    assert [c.get("/").status_code for _ in range(3)] == [200, 200, 429]
    assert c.get("/").json()["statusCode"] == 429
    assert c.get("/healthz").status_code == 200


def test_a_429_still_carries_cors_headers(monkeypatch):
    monkeypatch.setenv("THROTTLE_LIMIT", "1")
    monkeypatch.setenv("CORS_ORIGINS", "https://app.example.com")
    c = client()
    origin = {"origin": "https://app.example.com"}
    c.get("/", headers=origin)
    res = c.get("/", headers=origin)
    assert res.status_code == 429
    assert res.headers["access-control-allow-origin"] == "https://app.example.com"


@pytest.mark.parametrize(
    ("variables", "status"),
    [
        ({}, 200),
        ({"NODE_ENV": "production"}, 404),
        ({"NODE_ENV": "production", "DOCS_ENABLED": "true"}, 200),
        ({"DOCS_ENABLED": "false"}, 404),
    ],
)
def test_api_docs_are_off_in_production_unless_asked_for(
    monkeypatch, variables, status
):
    monkeypatch.delenv("NODE_ENV", raising=False)
    monkeypatch.delenv("DOCS_ENABLED", raising=False)
    for name, value in variables.items():
        monkeypatch.setenv(name, value)
    c = client()
    assert c.get("/openapi.json").status_code == status
    assert c.get("/docs").status_code == status


@pytest.mark.parametrize(
    ("name", "value"),
    [("THROTTLE_LIMIT", "ten"), ("THROTTLE_TTL_MS", "0"), ("DOCS_ENABLED", "yes")],
)
def test_a_bad_value_stops_startup_and_names_the_variable(monkeypatch, name, value):
    monkeypatch.setenv(name, value)
    with pytest.raises(ValueError, match=name):
        create_app()
