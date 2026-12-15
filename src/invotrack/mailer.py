"""Sending email over SMTP.

By default mail goes to Mailpit, a local test inbox, so nothing reaches a real person
until a real SMTP server is configured in .env.
"""

from __future__ import annotations

import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import make_msgid
from typing import Protocol

from invotrack.config import Settings


class MailError(Exception):
    """A message could not be delivered. The text is safe to show and store."""


@dataclass(frozen=True)
class OutgoingEmail:
    to: str
    subject: str
    body: str


class Mailer(Protocol):
    def send(self, message: OutgoingEmail) -> None: ...


def _one_line(value: str) -> str:
    # Header values must never contain line breaks (header injection).
    return " ".join(value.replace("\r", " ").replace("\n", " ").split())


class SMTPMailer:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def build(self, message: OutgoingEmail) -> EmailMessage:
        s = self.settings
        email = EmailMessage()
        email["From"] = _one_line(s.mail_from)
        email["To"] = _one_line(message.to)
        email["Subject"] = _one_line(message.subject)
        if s.mail_reply_to:
            email["Reply-To"] = _one_line(s.mail_reply_to)
        email["Message-ID"] = make_msgid(domain="invotrack.local")
        email.set_content(message.body)
        return email

    def send(self, message: OutgoingEmail) -> None:
        s = self.settings
        email = self.build(message)
        context = ssl.create_default_context()
        try:
            if s.smtp_security == "ssl":
                server: smtplib.SMTP = smtplib.SMTP_SSL(
                    s.smtp_host, s.smtp_port, timeout=s.smtp_timeout, context=context
                )
            else:
                server = smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=s.smtp_timeout)
            with server:
                if s.smtp_security == "starttls":
                    server.starttls(context=context)
                if s.smtp_username and s.smtp_password:
                    server.login(s.smtp_username, s.smtp_password.get_secret_value())
                server.send_message(email)
        except smtplib.SMTPAuthenticationError as exc:
            raise MailError("The email server rejected the username or password") from exc
        except smtplib.SMTPRecipientsRefused as exc:
            raise MailError("The email server refused the recipient address") from exc
        except (smtplib.SMTPException, OSError) as exc:
            # Keep the stored message short and free of server details.
            raise MailError(f"Could not send the email ({type(exc).__name__})") from exc
