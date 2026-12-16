"""Settings, read from environment variables (prefix INVOTRACK_) or a .env file.

Secrets (database password, SMTP password, secret key) are only ever read from the
environment. They are never returned by the API and never written to logs.
"""

from __future__ import annotations

import os
from datetime import date, datetime
from functools import lru_cache
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="INVOTRACK_", env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )

    # ------------------------------------------------------------------ app
    database_url: str = Field(
        default="sqlite:///./data/invotrack.db",
        description="SQLAlchemy URL. Docker uses PostgreSQL; SQLite works for a quick try.",
    )
    host: str = "127.0.0.1"
    port: int = 8000
    allowed_hosts: str = "localhost,127.0.0.1"
    business_name: str = "Your Business"
    currency: str = Field(default="PHP", min_length=3, max_length=3)
    timezone: str = "Asia/Manila"

    # Public showcase: demo data that resets every night, a shared demo sign-in, and no
    # email ever sent. See invotrack/demo.py.
    demo_mode: bool = False
    demo_reset_hour: int = Field(default=3, ge=0, le=23)

    # ------------------------------------------------------------------ security
    # Set to true only when the app sits behind a reverse proxy you control (for example a
    # hosting platform's load balancer). The client address is then read from
    # X-Forwarded-For, so login throttling counts each visitor separately.
    behind_proxy: bool = False
    # Session cookies are marked Secure when this is true. Turn it on behind HTTPS.
    secure_cookies: bool = False
    session_hours: int = Field(default=12, ge=1, le=24 * 30)
    login_max_attempts: int = Field(default=5, ge=1, le=100)
    login_lockout_minutes: int = Field(default=15, ge=1, le=24 * 60)

    # ------------------------------------------------------------------ reminders
    scheduler_enabled: bool = True
    reminder_hour: int = Field(default=8, ge=0, le=23)
    reminder_minute: int = Field(default=0, ge=0, le=59)

    # ------------------------------------------------------------------ email
    smtp_host: str = "localhost"
    smtp_port: int = 1025
    smtp_username: str | None = None
    smtp_password: SecretStr | None = None
    smtp_security: str = Field(default="none", pattern="^(none|starttls|ssl)$")
    smtp_timeout: int = Field(default=20, ge=1, le=120)
    mail_from: str = "InvoTrack <billing@example.com>"
    mail_reply_to: str | None = None

    # ------------------------------------------------------------------ limits
    max_import_kb: int = Field(default=2048, ge=1, le=20480)
    max_import_rows: int = Field(default=5000, ge=1, le=100_000)

    @field_validator("currency")
    @classmethod
    def _upper_currency(cls, value: str) -> str:
        if not value.isalpha():
            raise ValueError("currency must be a 3-letter ISO code such as PHP or USD")
        return value.upper()

    @field_validator("database_url")
    @classmethod
    def _psycopg_driver(cls, value: str) -> str:
        # Hosting platforms hand out postgres:// URLs; SQLAlchemy needs the driver named.
        for prefix in ("postgres://", "postgresql://"):
            if value.startswith(prefix):
                return "postgresql+psycopg://" + value.removeprefix(prefix)
        return value

    @field_validator("timezone")
    @classmethod
    def _valid_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError(f"unknown time zone: {value}") from exc
        return value

    @property
    def host_names(self) -> list[str]:
        """ALLOWED_HOSTS as a list, plus the public host name a hosting platform assigns."""
        hosts = [h.strip() for h in self.allowed_hosts.split(",") if h.strip()]
        # Render sets this to the service's own *.onrender.com name; it is not user input.
        platform_host = os.environ.get("RENDER_EXTERNAL_HOSTNAME", "").strip()
        if platform_host and platform_host not in hosts:
            hosts.append(platform_host)
        return hosts

    @property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.timezone)

    def today(self) -> date:
        """Today's date in the business time zone. Due dates are compared to this."""
        return datetime.now(self.tz).date()

    @property
    def mail_is_test_inbox(self) -> bool:
        """True when mail goes to a local test inbox such as Mailpit, not a real server."""
        if self.demo_mode:
            return True
        return self.smtp_host in {"localhost", "127.0.0.1", "mailpit"} and self.smtp_port == 1025


@lru_cache
def get_settings() -> Settings:
    return Settings()
