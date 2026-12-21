import pytest
from fastapi import HTTPException

from api_app.storage import StorageService, create_storage


@pytest.fixture
def storage(monkeypatch) -> StorageService:
    monkeypatch.setenv("STORAGE_BUCKET", "bucket")
    monkeypatch.setenv("STORAGE_ENDPOINT", "http://127.0.0.1:9000")
    monkeypatch.setenv("STORAGE_ACCESS_KEY_ID", "id")
    monkeypatch.setenv("STORAGE_SECRET_ACCESS_KEY", "secret")
    return create_storage()


def test_disabled_without_a_bucket(monkeypatch):
    monkeypatch.delenv("STORAGE_BUCKET", raising=False)
    service = create_storage()
    assert service.enabled is False
    with pytest.raises(HTTPException) as error:
        service.presign_download("a.txt")
    assert error.value.status_code == 503


def test_upload_url_is_signed_for_the_bucket_key_and_type(storage):
    url = storage.presign_upload("users/1/a.png", "image/png", 60)
    assert url.startswith("http://127.0.0.1:9000/bucket/users/1/a.png?")
    assert "X-Amz-Signature=" in url and "X-Amz-Expires=60" in url


def test_download_url(storage):
    assert "X-Amz-Signature=" in storage.presign_download("users/1/a.png")


@pytest.mark.parametrize(
    "key", ["../etc/passwd", "/abs", "a/../b", "bad key", "", "x" * 600]
)
def test_unsafe_keys_are_rejected(storage, key):
    with pytest.raises(HTTPException) as error:
        storage.presign_download(key)
    assert error.value.status_code == 400
