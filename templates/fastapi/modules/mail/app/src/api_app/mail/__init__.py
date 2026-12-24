"""Mail through SMTP (Mailpit in development) or Resend. MAIL_PROVIDER=none (the default) makes
`send` fail with a clear 503. Add a provider by implementing `MailProvider` and choosing it in
`create_provider`."""

from dataclasses import dataclass
from email.message import EmailMessage
from typing import Protocol

import aiosmtplib
import httpx
from fastapi import FastAPI, HTTPException, Request

from ..config import env, env_bool, env_int, read_secret


@dataclass
class MailMessage:
    to: str | list[str]
    subject: str
    text: str | None = None
    html: str | None = None


class MailProvider(Protocol):
    async def send(self, message: MailMessage, sender: str) -> None: ...


def recipients(to: str | list[str]) -> list[str]:
    return [to] if isinstance(to, str) else to


class SmtpProvider:
    def __init__(
        self,
        host: str,
        port: int,
        secure: bool,
        user: str | None,
        password: str | None,
    ) -> None:
        self.host, self.port, self.secure = host, port, secure
        self.user, self.password = user, password

    async def send(self, message: MailMessage, sender: str) -> None:
        mail = EmailMessage()
        mail["From"], mail["To"], mail["Subject"] = (
            sender,
            ", ".join(recipients(message.to)),
            message.subject,
        )
        mail.set_content(message.text or "")
        if message.html:
            mail.add_alternative(message.html, subtype="html")
        await aiosmtplib.send(
            mail,
            hostname=self.host,
            port=self.port,
            use_tls=self.secure,
            username=self.user if self.user and self.password else None,
            password=self.password if self.user and self.password else None,
        )


class ResendProvider:
    """Resend over its HTTP API (no SDK needed)."""

    def __init__(self, api_key: str, client: httpx.AsyncClient | None = None) -> None:
        self.api_key = api_key
        self.client = client or httpx.AsyncClient(timeout=10)

    async def send(self, message: MailMessage, sender: str) -> None:
        response = await self.client.post(
            "https://api.resend.com/emails",
            headers={"authorization": f"Bearer {self.api_key}"},
            json={
                "from": sender,
                "to": recipients(message.to),
                "subject": message.subject,
                "text": message.text,
                "html": message.html,
            },
        )
        if not response.is_success:
            raise RuntimeError(
                f"Resend rejected the message: HTTP {response.status_code}"
            )


class MailService:
    def __init__(self, provider: MailProvider | None, sender: str | None) -> None:
        self.provider, self.sender = provider, sender

    @property
    def enabled(self) -> bool:
        return self.provider is not None

    async def send(self, message: MailMessage) -> None:
        if self.provider is None or not self.sender:
            raise HTTPException(
                503, "Mail is not configured (set MAIL_PROVIDER and MAIL_FROM)"
            )
        if not message.text and not message.html:
            raise ValueError("A mail needs text or html")
        await self.provider.send(message, self.sender)


def create_provider() -> MailProvider | None:
    kind = env("MAIL_PROVIDER", "none")
    if kind == "smtp":
        return SmtpProvider(
            host=env("SMTP_HOST", "127.0.0.1") or "127.0.0.1",
            port=env_int("SMTP_PORT", 1025),
            secure=env_bool("SMTP_SECURE", False),
            user=env("SMTP_USER"),
            password=read_secret(env("SMTP_PASSWORD"), env("SMTP_PASSWORD_FILE")),
        )
    if kind == "resend":
        key = read_secret(env("RESEND_API_KEY"), env("RESEND_API_KEY_FILE"))
        if not key:
            raise RuntimeError("MAIL_PROVIDER=resend needs RESEND_API_KEY")
        return ResendProvider(key)
    return None


def install(app: FastAPI) -> None:
    app.state.mail = MailService(create_provider(), env("MAIL_FROM"))


def get_mail(request: Request) -> MailService:
    return request.app.state.mail
