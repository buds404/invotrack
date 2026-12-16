"""Command line: `invotrack serve | migrate | remind | demo | create-user | health`."""

from __future__ import annotations

import argparse
import getpass
import json
import logging
import sys
import urllib.request

from sqlalchemy import func, select

from invotrack.config import get_settings
from invotrack.db.models import Invoice, User
from invotrack.db.session import Database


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
        proxy_headers=settings.behind_proxy,
        forwarded_allow_ips="*" if settings.behind_proxy else None,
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


def cmd_demo(_: argparse.Namespace) -> int:
    """Fill an empty database with synthetic clients and invoices (dates relative to today)."""
    from invotrack.demo import DEMO_CLIENTS, DEMO_INVOICES, seed_demo

    settings = get_settings()
    db = _db()
    with db.session() as session:
        if session.scalar(select(func.count(Invoice.id))):
            print("The database already has invoices; demo data was not added.", file=sys.stderr)
            return 1
        seed_demo(session, settings.today())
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
