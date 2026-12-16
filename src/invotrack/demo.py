"""Demo data and the public demo mode.

`seed_demo` adds fictional clients and invoices with dates relative to today.

With INVOTRACK_DEMO_MODE=true the app runs as a public showcase:
- the database is wiped and refilled with demo data on start and every night,
- a shared demo account is created and its sign-in is shown on the login page,
- no email is ever sent: reminders are only written to the email log,
- account changes (new accounts, password changes) are refused.
"""

from __future__ import annotations

import logging
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import delete
from sqlalchemy.orm import Session

from invotrack.config import Settings
from invotrack.db.models import (
    AuthSession,
    Client,
    EmailLog,
    Invoice,
    ReminderRun,
    ReminderTemplate,
    User,
)
from invotrack.db.session import Database
from invotrack.mailer import MailError, OutgoingEmail
from invotrack.reminders import due_state, ensure_templates
from invotrack.security import hash_password

logger = logging.getLogger(__name__)

# Shown on the login page in demo mode. It only ever unlocks fictional data.
DEMO_EMAIL = "demo@invotrack.example"
DEMO_PASSWORD = "try-the-demo-2026"  # noqa: S105 - public on purpose
DEMO_NAME = "Demo User"

DEMO_CLIENTS = [
    ("Northwind Studio", "Maria Santos", "accounts@northwind.example"),
    ("Bluefin Logistics", "Paolo Reyes", "billing@bluefin.example"),
    ("Harborview Dental Clinic", "Dr. Ana Cruz", "admin@harborview-dental.invalid"),
    ("Summit Ridge Builders", "Jon Villanueva", "ap@summitridge.example"),
    ("Lumen Coffee Roasters", "Bea Lim", "hello@lumencoffee.example"),
    ("Pinecrest Academy", "Grace Navarro", "finance@pinecrest.example"),
    ("Atlas Print Co.", None, "orders@atlasprint.example"),
]
# (client index, number, days from today to due date, amount, description, status, paid days ago)
DEMO_INVOICES = [
    (0, "INV-2026-1031", -42, "48500.00", "Brand identity refresh, phase 2", "open", None),
    (0, "INV-2026-1058", 12, "18500.00", "Website maintenance retainer (December)", "open", None),
    (1, "INV-2026-1037", -16, "126000.00", "Route optimisation workshop and report", "open", None),
    (1, "INV-2026-1049", -8, "32750.00", "Fleet dashboard setup", "open", None),
    (2, "INV-2026-1044", -3, "9800.00", "Appointment reminder automation", "open", None),
    (2, "INV-2026-1061", 3, "9800.00", "Monthly support (December)", "open", None),
    (3, "INV-2026-1022", -63, "215000.00", "Project costing system, milestone 1", "open", None),
    (3, "INV-2026-1063", 0, "54000.00", "Project costing system, milestone 2", "open", None),
    (4, "INV-2026-1052", 5, "14250.00", "Online ordering page", "open", None),
    (4, "INV-2026-1018", -30, "14250.00", "Loyalty card design", "paid", 21),
    (5, "INV-2026-1040", -20, "67500.00", "Enrolment form automation", "paid", 18),
    (5, "INV-2026-1065", 21, "67500.00", "Parent portal, phase 1", "open", None),
    (6, "INV-2026-1012", -75, "8900.00", "Catalogue layout", "paid", 78),
    (6, "INV-2026-1056", 9, "12400.00", "Print order tracker", "open", None),
    (1, "INV-2026-1009", -88, "41000.00", "Warehouse layout review", "paid", 80),
    (0, "INV-2026-1004", -110, "36000.00", "Brand identity refresh, phase 1", "paid", 104),
    (3, "INV-2026-1001", -130, "98000.00", "Discovery and requirements", "paid", 120),
    (2, "INV-2026-0998", -140, "9800.00", "Monthly support (August)", "paid", 138),
]


class DemoMailer:
    """Sends nothing. The email log still records every message.

    Addresses on the reserved .invalid domain fail like a real bounce, so the demo can
    show what happens when reminders can't reach a client.
    """

    def send(self, message: OutgoingEmail) -> None:
        if message.to.lower().endswith(".invalid"):
            raise MailError("The email server refused the recipient address")


def seed_demo(session: Session, today: date) -> None:
    """Add the fictional clients and invoices. Expects no invoices to exist yet."""
    ensure_templates(session)
    clients = [Client(name=n, contact_name=c, email=e) for n, c, e in DEMO_CLIENTS]
    session.add_all(clients)
    for ci, number, due_in, amount, description, status, paid_ago in DEMO_INVOICES:
        due = today + timedelta(days=due_in)
        session.add(
            Invoice(
                number=number,
                client=clients[ci],
                issue_date=due - timedelta(days=30),
                due_date=due,
                amount=Decimal(amount),
                description=description,
                status=status,
                due_state=due_state(due, today),
                paid_on=today - timedelta(days=paid_ago) if paid_ago else None,
            )
        )


def reset_demo(db: Database, settings: Settings) -> None:
    """Wipe every table and refill it: demo account, demo data, one reminder run."""
    from invotrack.reminders import ReminderService

    today = settings.today()
    with db.session() as session:
        # Children first, so foreign keys never point at a deleted row.
        for model in (EmailLog, ReminderRun, AuthSession, Invoice, Client, ReminderTemplate, User):
            session.execute(delete(model))
        session.add(
            User(email=DEMO_EMAIL, name=DEMO_NAME, password_hash=hash_password(DEMO_PASSWORD))
        )
        seed_demo(session, today)
    # Fill the email log and run history so the Activity pages have something to show.
    ReminderService(db, settings, DemoMailer()).run(trigger="schedule", today=today)
    logger.info("Demo data reset for %s", today.isoformat())
