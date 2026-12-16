"""The web app: JSON API, the daily scheduler and the React front end.

Security
- Binds to 127.0.0.1 by default and only answers to the Host names in ALLOWED_HOSTS
  (blocks DNS-rebinding attacks).
- Sign-in uses an HttpOnly, SameSite=Strict session cookie. Only a hash of the cookie
  value is stored. Passwords are hashed with Argon2id. Repeated failed sign-ins are
  locked out for a while.
- Every state-changing request needs the per-session CSRF token in a header. The API
  sends no CORS headers, so other websites cannot read it.
- All input is validated by Pydantic models; SQL is built by SQLAlchemy with bound
  parameters only.
- Strict security headers (Content-Security-Policy, no framing, no MIME sniffing).
"""

from __future__ import annotations

import logging
import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select
from starlette.middleware.trustedhost import TrustedHostMiddleware

from invotrack import __version__
from invotrack.config import Settings, get_settings
from invotrack.db.models import ReminderRun
from invotrack.db.session import Database
from invotrack.mailer import Mailer, SMTPMailer
from invotrack.reminders import ReminderService, ensure_templates
from invotrack.security import LoginThrottle
from invotrack.web import routes_auth, routes_data, routes_overview, routes_reminders
from invotrack.web.deps import AppContext
from invotrack.web.routes_data import FieldError

logger = logging.getLogger(__name__)
HERE = Path(__file__).parent
FRONTEND = HERE / "static" / "app"

SECURITY_HEADERS = {
    "Content-Security-Policy": (
        "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; "
        "font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; "
        "frame-ancestors 'none'; form-action 'self'"
    ),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}

NOT_BUILT = """<!doctype html><html lang="en"><meta charset="utf-8"><title>InvoTrack</title>
<body style="font-family:system-ui;margin:4rem;color:#18181b">
<h1>InvoTrack</h1><p>The web app has not been built yet. Run
<code>npm ci &amp;&amp; npm run build</code> in the <code>frontend</code> folder, or use Docker.
The API is running: see <a href="/api/docs">/api/docs</a>.</p></body></html>"""


def start_scheduler(ctx: AppContext) -> Any:
    from apscheduler.schedulers.background import BackgroundScheduler
    from apscheduler.triggers.cron import CronTrigger

    s = ctx.settings
    scheduler = BackgroundScheduler(timezone=s.tz)
    scheduler.add_job(
        ctx.reminders.run,
        CronTrigger(hour=s.reminder_hour, minute=s.reminder_minute, timezone=s.tz),
        id="daily-reminders",
        kwargs={"trigger": "schedule"},
        max_instances=1,
        coalesce=True,
        misfire_grace_time=6 * 3600,
    )
    if s.demo_mode:
        from invotrack.demo import reset_demo

        scheduler.add_job(
            reset_demo,
            CronTrigger(hour=s.demo_reset_hour, minute=0, timezone=s.tz),
            id="demo-reset",
            args=[ctx.db, s],
            max_instances=1,
            coalesce=True,
        )
    scheduler.start()

    # Catch up if the app was off at reminder time today.
    now = datetime.now(s.tz)
    due = now.replace(hour=s.reminder_hour, minute=s.reminder_minute, second=0, microsecond=0)
    with ctx.db.session() as session:
        ran_today = session.scalar(
            select(ReminderRun.id).where(
                ReminderRun.run_date == now.date(), ReminderRun.trigger == "schedule"
            )
        )
    if now >= due and not ran_today:
        logger.info("Reminder time has passed today; running the missed check now")
        threading.Thread(
            target=ctx.reminders.run, kwargs={"trigger": "schedule"}, daemon=True
        ).start()
    return scheduler


def create_app(
    settings: Settings | None = None,
    db: Database | None = None,
    mailer: Mailer | None = None,
    run_scheduler: bool | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    db = db or Database(settings.database_url)
    if settings.demo_mode:
        from invotrack.demo import DemoMailer

        # A public demo never sends email, whatever SMTP settings are present.
        mailer = DemoMailer()
    ctx = AppContext(
        settings=settings,
        db=db,
        reminders=ReminderService(db, settings, mailer or SMTPMailer(settings)),
        throttle=LoginThrottle(settings.login_max_attempts, settings.login_lockout_minutes * 60),
    )
    use_scheduler = settings.scheduler_enabled if run_scheduler is None else run_scheduler

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        db.migrate()
        if settings.demo_mode:
            from invotrack.demo import reset_demo

            reset_demo(db, settings)
        with db.session() as session:
            ensure_templates(session)
        if use_scheduler:
            ctx.scheduler = start_scheduler(ctx)
        yield
        if ctx.scheduler is not None:
            ctx.scheduler.shutdown(wait=False)  # type: ignore[attr-defined]

    app = FastAPI(
        title="InvoTrack",
        version=__version__,
        description=(
            "Track invoices and send polite, escalating payment reminders automatically. "
            "Sign in through the web app first: the API uses the same session cookie, and "
            "write requests need the X-CSRF-Token header from /api/auth/state."
        ),
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
        lifespan=lifespan,
    )
    app.state.ctx = ctx
    app.add_middleware(
        TrustedHostMiddleware,
        allowed_hosts=settings.host_names,
    )

    @app.middleware("http")
    async def security_headers(request: Request, call_next):  # type: ignore[no-untyped-def]
        response = await call_next(request)
        for key, value in SECURITY_HEADERS.items():
            response.headers.setdefault(key, value)
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        if request.url.path.startswith("/api/docs"):
            # Swagger UI needs its own CDN assets and an inline script.
            response.headers["Content-Security-Policy"] = (
                "default-src 'self'; img-src 'self' data: https://fastapi.tiangolo.com; "
                "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
                "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
                "frame-ancestors 'none'"
            )
        return response

    @app.exception_handler(FieldError)
    async def field_error(_: Request, exc: FieldError) -> JSONResponse:
        return JSONResponse(
            {"detail": exc.detail, "errors": exc.errors}, status_code=exc.status_code
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        errors: dict[str, str] = {}
        for err in exc.errors():
            loc = [str(p) for p in err.get("loc", ()) if p not in ("body", "query", "path")]
            message = str(err.get("msg", "Invalid value")).removeprefix("Value error, ")
            field = loc[-1] if loc else ""
            if ": " in message and not field:
                field, message = message.split(": ", 1)
            errors.setdefault(field or "_", _friendly(field, message))
        first = next(iter(errors.values()), "Some values are not valid")
        return JSONResponse({"detail": first, "errors": errors}, status_code=422)

    @app.get("/api/health", include_in_schema=False)
    def health() -> dict[str, str]:
        return {"status": "ok", "version": __version__}

    app.include_router(routes_auth.router)
    app.include_router(routes_overview.router)
    app.include_router(routes_data.router)
    app.include_router(routes_reminders.router)

    # ----------------------------------------------------------- front end
    if (FRONTEND / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=FRONTEND / "assets"), name="assets")

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def spa(path: str) -> Response:
        if path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        index = FRONTEND / "index.html"
        static = (FRONTEND / path).resolve()
        if path and static.is_file() and static.is_relative_to(FRONTEND.resolve()):
            return FileResponse(static)
        if index.is_file():
            return FileResponse(index, headers={"Cache-Control": "no-cache"})
        return HTMLResponse(NOT_BUILT)

    return app


def _friendly(field: str, message: str) -> str:
    if "valid email" in message:
        return "Enter a valid email address"
    if field == "amount" and "greater than 0" in message:
        return "Amount must be more than zero"
    if field == "amount" and "decimal places" in message:
        return "Use at most 2 decimal places"
    if field == "number" and "pattern" in message:
        return "Use letters, numbers and - _ / . # only"
    if field == "phone" and "pattern" in message:
        return "Use digits and + ( ) - only"
    if "at least 1 character" in message or message == "Field required":
        return "This field is required"
    return message[:1].upper() + message[1:]
