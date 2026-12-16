"""Test setup.

Tests use a fresh SQLite database by default. Set INVOTRACK_TEST_DATABASE_URL to a
PostgreSQL URL to run the same tests against PostgreSQL (CI does both).
"""

from __future__ import annotations

import os
from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from invotrack.config import Settings
from invotrack.db.models import Client, Invoice
from invotrack.db.session import Database
from invotrack.mailer import MailError, OutgoingEmail
from invotrack.reminders import due_state
from invotrack.web.app import create_app

TODAY = date(2026, 12, 15)
PASSWORD = "correct horse battery"


class FakeMailer:
    def __init__(self) -> None:
        self.sent: list[OutgoingEmail] = []
        self.fail_next = 0

    def send(self, message: OutgoingEmail) -> None:
        if self.fail_next:
            self.fail_next -= 1
            raise MailError("Could not send the email (ConnectionRefusedError)")
        self.sent.append(message)


class FixedSettings(Settings):
    def today(self) -> date:  # type: ignore[override]
        return TODAY


@pytest.fixture
def settings(tmp_path) -> Settings:
    url = os.environ.get("INVOTRACK_TEST_DATABASE_URL") or f"sqlite:///{tmp_path}/test.db"
    return FixedSettings(
        _env_file=None,
        database_url=url,
        business_name="Acme Consulting",
        currency="PHP",
        timezone="Asia/Manila",
        scheduler_enabled=False,
    )


@pytest.fixture
def db(settings) -> Database:
    database = Database(settings.database_url)
    if database.engine.dialect.name == "postgresql":
        with database.engine.begin() as conn:
            conn.execute(text("DROP SCHEMA public CASCADE"))
            conn.execute(text("CREATE SCHEMA public"))
    database.migrate()
    yield database
    database.engine.dispose()


@pytest.fixture
def mailer() -> FakeMailer:
    return FakeMailer()


@pytest.fixture
def app(settings, db, mailer):
    return create_app(settings, db=db, mailer=mailer, run_scheduler=False)


@pytest.fixture
def anon(app):
    with TestClient(app, base_url="http://localhost") as client:
        yield client


@pytest.fixture
def client(anon):
    """A signed-in client that sends the CSRF token on every request."""
    response = anon.post(
        "/api/auth/setup", json={"name": "Boss", "email": "boss@example.com", "password": PASSWORD}
    )
    assert response.status_code == 201, response.text
    anon.headers["X-CSRF-Token"] = response.json()["csrf_token"]
    return anon


def add_invoice(
    db: Database,
    number: str,
    due: date,
    amount: str = "1000.00",
    status: str = "open",
    email: str = "pay@client.example",
    paused: bool = False,
) -> int:
    with db.session() as session:
        client = session.query(Client).filter_by(email=email).first()
        if client is None:
            client = Client(name="Client Co", contact_name="Casey", email=email)
            session.add(client)
        invoice = Invoice(
            number=number,
            client=client,
            issue_date=min(due, TODAY),
            due_date=due,
            amount=Decimal(amount),
            status=status,
            due_state=due_state(due, TODAY),
            reminders_paused=paused,
        )
        session.add(invoice)
        session.flush()
        return invoice.id
