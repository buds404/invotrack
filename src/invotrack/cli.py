"""Command line: `invotrack serve | migrate | remind | demo | create-user | health`."""

from __future__ import annotations

import argparse
import getpass
import json
import logging
import sys
import urllib.request
from datetime import timedelta
from decimal import Decimal

from sqlalchemy import func, select

from invotrack.config import get_settings
from invotrack.db.models import Client, Invoice, User
from invotrack.db.session import Database
from invotrack.reminders import due_state, ensure_templates


def _db() -> Database:
    db = Database(get_settings().database_url)
    db.migrate()
    return db


def cmd_serve(_: argparse.Namespace) -> int:
    import uvicorn

    from invotrack.web.app import create_app

    settings = get_settings()
    # One worker: the scheduler lives in this process.
    uvicorn.run(
        create_app(settings),
        host=settings.host,
        port=settings.port,
        proxy_headers=False,
        server_header=False,
        log_level="info",
    )
    return 0


def cmd_migrate(_: argparse.Namespace) -> int:
    _db()
    print("Database is up to date.")
    return 0


def cmd_remind(_: argparse.Namespace) -> int:
    from invotrack.mailer import SMTPMailer
    from invotrack.reminders import ReminderService

    settings = get_settings()
    run = ReminderService(_db(), settings, SMTPMailer(settings)).run(trigger="manual")
    print(f"Checked {run.checked}, sent {run.sent}, failed {run.failed}, skipped {run.skipped}.")
    return 1 if run.error else 0


def cmd_create_user(args: argparse.Namespace) -> int:
    from invotrack.security import hash_password, password_problem

    db = _db()
    email = args.email.strip().lower()
    password = getpass.getpass("Password: ")
    if problem := password_problem(password, email):
        print(problem, file=sys.stderr)
        return 1
    if getpass.getpass("Repeat password: ") != password:
        print("The passwords don't match.", file=sys.stderr)
        return 1
    with db.session() as session:
        if session.scalar(select(User).where(User.email == email)):
            print("An account with that email already exists.", file=sys.stderr)
            return 1
        session.add(User(email=email, name=args.name, password_hash=hash_password(password)))
    print(f"Created account for {email}.")
    return 0


DEMO_CLIENTS = [
    ("Northwind Studio", "Maria Santos", "accounts@northwind.example"),
    ("Bluefin Logistics", "Paolo Reyes", "billing@bluefin.example"),
    ("Harborview Dental Clinic", "Dr. Ana Cruz", "admin@harborview.example"),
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
    (6, "INV-2026-1012", -75, "8900.00", "Catalogue layout", "paid", 70),
    (6, "INV-2026-1056", 9, "12400.00", "Print order tracker", "open", None),
    (1, "INV-2026-1009", -88, "41000.00", "Warehouse layout review", "paid", 80),
    (0, "INV-2026-1004", -110, "36000.00", "Brand identity refresh, phase 1", "paid", 104),
    (3, "INV-2026-1001", -130, "98000.00", "Discovery and requirements", "paid", 120),
    (2, "INV-2026-0998", -140, "9800.00", "Monthly support (August)", "paid", 138),
]


def cmd_demo(_: argparse.Namespace) -> int:
    """Fill an empty database with synthetic clients and invoices (dates relative to today)."""
    settings = get_settings()
    db = _db()
    today = settings.today()
    with db.session() as session:
        if session.scalar(select(func.count(Invoice.id))):
            print("The database already has invoices; demo data was not added.", file=sys.stderr)
            return 1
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
    print(f"Added {len(DEMO_CLIENTS)} clients and {len(DEMO_INVOICES)} invoices (all fictional).")
    return 0


def cmd_health(_: argparse.Namespace) -> int:
    settings = get_settings()
    url = f"http://127.0.0.1:{settings.port}/api/health"
    try:
        with urllib.request.urlopen(url, timeout=4) as response:  # noqa: S310 - fixed local URL
            ok = json.load(response).get("status") == "ok"
    except Exception:
        ok = False
    return 0 if ok else 1


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )
    logging.getLogger("alembic").setLevel(logging.WARNING)
    parser = argparse.ArgumentParser(prog="invotrack", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("serve", help="start the web app and the daily scheduler").set_defaults(
        func=cmd_serve
    )
    sub.add_parser("migrate", help="create or update the database tables").set_defaults(
        func=cmd_migrate
    )
    sub.add_parser("remind", help="run the reminder check once, now").set_defaults(func=cmd_remind)
    sub.add_parser("demo", help="add fictional demo clients and invoices").set_defaults(
        func=cmd_demo
    )
    create = sub.add_parser("create-user", help="create a sign-in account")
    create.add_argument("--email", required=True)
    create.add_argument("--name", required=True)
    create.set_defaults(func=cmd_create_user)
    sub.add_parser("health", help="exit 0 if the web app answers").set_defaults(func=cmd_health)
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
