#!/bin/sh
# Generate Python gRPC stubs from packages/proto into src/ai_grpc/generated (gitignored).
set -eu
cd "$(dirname "$0")/.."

PROTO_DIR="../../packages/proto/kit/ai/v1"
OUT_DIR="src/ai_grpc/generated"

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"

uv run python -m grpc_tools.protoc \
	-I "$PROTO_DIR" \
	--python_out="$OUT_DIR" \
	--pyi_out="$OUT_DIR" \
	--grpc_python_out="$OUT_DIR" \
	"$PROTO_DIR"/*.proto

# protoc emits top-level imports ("import ai_pb2"); make them package-relative.
for f in "$OUT_DIR"/*_pb2_grpc.py; do
	sed -i -E 's/^import ([a-z_0-9]+_pb2) as /from . import \1 as /' "$f"
done
touch "$OUT_DIR/__init__.py"
