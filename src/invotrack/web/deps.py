"""Shared request dependencies: database session, signed-in user and CSRF check."""

from __future__ import annotations

import hmac
import threading
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from invotrack.config import Settings
from invotrack.db.models import AuthSession, User
from invotrack.db.session import Database
from invotrack.reminders import ReminderService, refresh_due_states
from invotrack.security import LoginThrottle, token_hash

SESSION_COOKIE = "invotrack_session"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


@dataclass
class AppContext:
    settings: Settings
    db: Database
    reminders: ReminderService
    throttle: LoginThrottle
    scheduler: object | None = None
    _refreshed_on: date | None = None
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def fresh_states(self, session: Session) -> None:
        """Make sure due states reflect today's date (cheap; runs once per day)."""
        today = self.settings.today()
        if self._refreshed_on == today:
            return
        with self._lock:
            refresh_due_states(session, today)
            session.flush()
            self._refreshed_on = today

    def next_run_at(self) -> datetime | None:
        if self.scheduler is None:
            return None
        job = self.scheduler.get_job("daily-reminders")  # type: ignore[attr-defined]
        return job.next_run_time if job else None


def get_ctx(request: Request) -> AppContext:
    return request.app.state.ctx


Ctx = Annotated[AppContext, Depends(get_ctx)]


def get_db(ctx: Ctx) -> Iterator[Session]:
    with ctx.db.session() as session:
        yield session


DB = Annotated[Session, Depends(get_db)]


@dataclass
class Signed:
    user: User
    session: AuthSession


def current_session(request: Request, db: DB) -> Signed:
    token = request.cookies.get(SESSION_COOKIE)
    if not token or len(token) > 100:
        raise HTTPException(status_code=401, detail="Please sign in")
    auth = db.scalar(select(AuthSession).where(AuthSession.token_hash == token_hash(token)))
    if auth is None or auth.expires_at <= datetime.now(UTC):
        raise HTTPException(status_code=401, detail="Your session has ended. Please sign in again")
    if request.method not in SAFE_METHODS:
        sent = request.headers.get("x-csrf-token", "")
        if not sent or not hmac.compare_digest(sent, auth.csrf_token):
            raise HTTPException(status_code=403, detail="Missing or invalid CSRF token")
    return Signed(user=auth.user, session=auth)


CurrentUser = Annotated[Signed, Depends(current_session)]
