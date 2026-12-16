"""Public demo mode: reset, shared sign-in, no email, no account changes."""

from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from invotrack.config import Settings
from invotrack.db.models import Client, EmailLog, Invoice, User
from invotrack.demo import DEMO_CLIENTS, DEMO_EMAIL, DEMO_INVOICES, DEMO_PASSWORD, reset_demo
from invotrack.web.app import create_app

from .conftest import FixedSettings


def _demo_settings(settings: Settings) -> Settings:
    return FixedSettings(
        _env_file=None,
        database_url=settings.database_url,
        business_name="Brightline Studio",
        demo_mode=True,
        smtp_host="smtp.example.com",  # must be ignored in demo mode
        smtp_port=587,
    )


def test_database_url_gets_psycopg_driver() -> None:
    s = Settings(_env_file=None, database_url="postgres://u:p@h:5432/d")
    assert s.database_url == "postgresql+psycopg://u:p@h:5432/d"
    s = Settings(_env_file=None, database_url="postgresql://u:p@h/d")
    assert s.database_url == "postgresql+psycopg://u:p@h/d"


def test_reset_replaces_everything_with_demo_data(settings, db, mailer) -> None:
    demo = _demo_settings(settings)
    with db.session() as session:
        session.add(User(email="someone@example.com", name="X", password_hash="x"))
        session.add(Client(name="Visitor's client", email="v@example.com"))
    reset_demo(db, demo)
    reset_demo(db, demo)  # twice in a row is fine
    with db.session() as session:
        assert session.scalars(select(User.email)).all() == [DEMO_EMAIL]
        assert session.scalar(select(func.count(Client.id))) == len(DEMO_CLIENTS)
        assert session.scalar(select(func.count(Invoice.id))) == len(DEMO_INVOICES)
        assert session.scalar(select(func.count(EmailLog.id))) > 0
        # One demo client has a bouncing address, to show the warning.
        statuses = set(session.scalars(select(EmailLog.status)))
        assert statuses == {"sent", "failed"}
    assert mailer.sent == []


def test_demo_app_signs_in_with_shown_login_and_sends_no_email(settings, db, mailer) -> None:
    app = create_app(_demo_settings(settings), db=db, mailer=mailer, run_scheduler=False)
    with TestClient(app, base_url="http://localhost") as anon:
        state = anon.get("/api/auth/state").json()
        assert state["setup_required"] is False
        assert state["demo"] == {"email": DEMO_EMAIL, "password": DEMO_PASSWORD}

        assert anon.post(
            "/api/auth/setup", json={"name": "Me", "email": "me@example.com", "password": "x" * 12}
        ).status_code in (403, 409)

        response = anon.post(
            "/api/auth/login", json={"email": DEMO_EMAIL, "password": DEMO_PASSWORD}
        )
        assert response.status_code == 200, response.text
        anon.headers["X-CSRF-Token"] = response.json()["csrf_token"]

        assert anon.get("/api/settings").json()["mail_is_test_inbox"] is True
        changed = anon.post(
            "/api/auth/password",
            json={"current_password": DEMO_PASSWORD, "new_password": "another-password-1"},
        )
        assert changed.status_code == 403
        assert anon.get("/api/auth/profile").json()["locked"] is True
        renamed = anon.patch("/api/auth/profile", json={"name": "Me", "email": DEMO_EMAIL})
        assert renamed.status_code == 403
        assert anon.post("/api/auth/sign-out-others").status_code == 403

        run = anon.post("/api/reminders/run")
        assert run.status_code == 200, run.text
        test = anon.post("/api/settings/test-email", json={})
        assert test.status_code == 200
        assert "no email was sent" in test.json()["detail"]
    assert mailer.sent == []
