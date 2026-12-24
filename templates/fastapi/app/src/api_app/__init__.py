import os

import uvicorn


def main() -> None:
    """Production entrypoint (`uv run api-app`): no reload, bind all interfaces."""
    uvicorn.run(
        "api_app.app:app",
        host=os.environ.get("HOST", "0.0.0.0"),
        port=int(os.environ.get("PORT", "3001")),
        # Whose X-Forwarded-For is believed, so the rate limit is per client behind a reverse proxy.
        forwarded_allow_ips=os.environ.get("TRUSTED_PROXIES") or "127.0.0.1",
        # app.py logs each request itself, with its request id.
        access_log=False,
        # Above a load balancer's idle timeout (commonly 60s), to avoid sporadic 502s.
        timeout_keep_alive=72,
    )
