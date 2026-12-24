import os

import uvicorn


def main() -> None:
    """Production entrypoint (`uv run ai-grpc`): no reload, bind all interfaces."""
    uvicorn.run(
        "ai_grpc.app:app",
        host=os.environ.get("HOST", "0.0.0.0"),
        port=int(os.environ.get("PORT", "8000")),
    )
