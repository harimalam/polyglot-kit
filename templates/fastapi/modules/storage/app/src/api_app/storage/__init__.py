"""Object storage on any S3-compatible service. Files never pass through the API: it signs a
short-lived URL and the client uploads or downloads directly (presigned URLs). Namespace keys by
owner (`users/<id>/...`) and check ownership before signing."""

import asyncio
import re
from typing import Any

import boto3
from botocore.config import Config
from fastapi import FastAPI, HTTPException, Request

from ..config import env, env_bool, read_secret

SAFE_KEY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._\-/]{0,511}$")


class StorageService:
    def __init__(self, client: Any | None, bucket: str | None) -> None:
        self.client, self.bucket = client, bucket

    @property
    def enabled(self) -> bool:
        return self.client is not None and bool(self.bucket)

    def presign_upload(self, key: str, content_type: str, expires_in: int = 900) -> str:
        """A URL the client can PUT the file to; the Content-Type must match what was signed."""
        return self._s3().generate_presigned_url(
            "put_object",
            Params={
                "Bucket": self._bucket(),
                "Key": self._key(key),
                "ContentType": content_type,
            },
            ExpiresIn=expires_in,
        )

    def presign_download(self, key: str, expires_in: int = 900) -> str:
        return self._s3().generate_presigned_url(
            "get_object",
            Params={"Bucket": self._bucket(), "Key": self._key(key)},
            ExpiresIn=expires_in,
        )

    async def remove(self, key: str) -> None:
        await asyncio.to_thread(
            self._s3().delete_object, Bucket=self._bucket(), Key=self._key(key)
        )

    def _key(self, key: str) -> str:
        """Rejects keys that could escape a prefix or confuse tooling."""
        if not SAFE_KEY.fullmatch(key) or ".." in key.split("/"):
            raise HTTPException(400, "Invalid storage key")
        return key

    def _s3(self) -> Any:
        if self.client is None:
            raise HTTPException(
                503, "Storage is not configured (set STORAGE_BUCKET and credentials)"
            )
        return self.client

    def _bucket(self) -> str:
        if not self.bucket:
            raise HTTPException(503, "STORAGE_BUCKET is not set")
        return self.bucket


def create_storage() -> StorageService:
    bucket = env("STORAGE_BUCKET")
    if not bucket:
        return StorageService(None, None)
    key_id = env("STORAGE_ACCESS_KEY_ID")
    secret = read_secret(
        env("STORAGE_SECRET_ACCESS_KEY"), env("STORAGE_SECRET_ACCESS_KEY_FILE")
    )
    client = boto3.client(
        "s3",
        region_name=env("STORAGE_REGION", "us-east-1"),
        endpoint_url=env("STORAGE_ENDPOINT"),
        config=Config(
            signature_version="s3v4",
            s3={
                "addressing_style": "path"
                if env_bool("STORAGE_FORCE_PATH_STYLE", True)
                else "auto"
            },
        ),
        # Without explicit keys boto3 falls back to its default chain (IAM role, env, ...).
        aws_access_key_id=key_id if key_id and secret else None,
        aws_secret_access_key=secret if key_id and secret else None,
    )
    return StorageService(client, bucket)


def install(app: FastAPI) -> None:
    app.state.storage = create_storage()


def get_storage(request: Request) -> StorageService:
    return request.app.state.storage
