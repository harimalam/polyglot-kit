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
    assert c.get("/readyz").json() == {"status": "ok", "checks": {}}

    async def down() -> bool:
        return False

    app.state.checks["db"] = down
    res = c.get("/readyz")
    assert res.status_code == 503
    assert res.json() == {"status": "unavailable", "checks": {"db": "down"}}
    assert (
        c.get("/healthz").status_code == 200
    )  # liveness never depends on a dependency


def test_a_check_that_raises_counts_as_down():
    app = create_app()

    async def boom() -> bool:
        raise RuntimeError("nope")

    app.state.checks["cache"] = boom
    assert TestClient(app).get("/readyz").json()["checks"] == {"cache": "down"}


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
