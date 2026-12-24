from fastapi.testclient import TestClient

from ai_grpc.app import app


def test_liveness_and_readiness(monkeypatch):
    monkeypatch.setenv("GRPC_ADDRESS", "127.0.0.1:0")
    with TestClient(app) as client:  # runs the lifespan: starts the gRPC server
        assert client.get("/healthz").json() == {"status": "ok"}
        assert client.get("/readyz").status_code == 200
    # lifespan ended: draining/stopped -> not ready, but the process-level route still answers
    assert app.state.ready is False


def test_not_ready_before_startup():
    client = TestClient(app)  # no context manager -> lifespan not run
    app.state.ready = False
    assert client.get("/readyz").status_code == 503
    assert client.get("/healthz").status_code == 200


def test_readiness_reports_the_modules_and_fails_when_one_is_down():
    async def down() -> str:
        return "down"

    app.state.ready = True
    app.state.checks["probe"] = down
    try:
        res = TestClient(app).get("/readyz")
        assert res.status_code == 503
        assert res.json()["checks"]["probe"] == "down"
    finally:
        del app.state.checks["probe"]
