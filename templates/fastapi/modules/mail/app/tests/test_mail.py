import httpx
import pytest
from fastapi import HTTPException

from api_app.mail import (
    MailMessage,
    MailService,
    ResendProvider,
    SmtpProvider,
    create_provider,
)


class Recorder:
    def __init__(self) -> None:
        self.sent: list[tuple[MailMessage, str]] = []

    async def send(self, message, sender):
        self.sent.append((message, sender))


async def test_unconfigured_mail_is_a_clear_503():
    with pytest.raises(HTTPException) as error:
        await MailService(None, None).send(MailMessage("a@b.c", "hi", text="x"))
    assert error.value.status_code == 503


async def test_a_mail_needs_a_body():
    with pytest.raises(ValueError):
        await MailService(Recorder(), "me@x.y").send(MailMessage("a@b.c", "hi"))


async def test_sends_with_the_configured_sender():
    recorder = Recorder()
    await MailService(recorder, "me@x.y").send(MailMessage("a@b.c", "hi", text="x"))
    assert recorder.sent[0][1] == "me@x.y"


async def test_resend_posts_the_message_with_the_key():
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["auth"] = request.headers["authorization"]
        seen["body"] = request.content.decode()
        return httpx.Response(200, json={"id": "1"})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    await ResendProvider("key", client).send(
        MailMessage(["a@b.c"], "Subject", text="Body"), "me@x.y"
    )
    assert seen["auth"] == "Bearer key"
    assert '"subject":"Subject"' in seen["body"].replace(" ", "")


async def test_resend_rejection_is_an_error():
    client = httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _: httpx.Response(422))
    )
    with pytest.raises(RuntimeError, match="422"):
        await ResendProvider("key", client).send(
            MailMessage("a@b.c", "s", text="b"), "m@x.y"
        )


async def test_smtp_builds_a_multipart_message(monkeypatch):
    captured = {}

    async def fake_send(message, **kwargs):
        captured["message"], captured["kwargs"] = message, kwargs

    monkeypatch.setattr("api_app.mail.aiosmtplib.send", fake_send)
    await SmtpProvider("127.0.0.1", 1025, False, None, None).send(
        MailMessage("a@b.c", "Hi", text="plain", html="<b>rich</b>"), "me@x.y"
    )
    assert captured["message"]["Subject"] == "Hi"
    assert captured["message"].is_multipart()
    assert captured["kwargs"]["port"] == 1025


def test_provider_selection(monkeypatch):
    monkeypatch.setenv("MAIL_PROVIDER", "none")
    assert create_provider() is None
    monkeypatch.setenv("MAIL_PROVIDER", "smtp")
    assert isinstance(create_provider(), SmtpProvider)
    monkeypatch.setenv("MAIL_PROVIDER", "resend")
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    with pytest.raises(RuntimeError, match="RESEND_API_KEY"):
        create_provider()
