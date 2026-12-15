"""Importing invoices (and their clients) from a CSV file.

Every row is checked first. A preview shows what will be created and what is wrong, and
only valid rows are saved. Clients are matched by email address and created when new.
"""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from email_validator import EmailNotValidError, validate_email
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from invotrack.db.models import Client, Invoice
from invotrack.reminders import due_state

COLUMNS = {
    "invoice_number": ("invoice_number", "invoice number", "invoice no", "invoice #", "number"),
    "client_name": ("client_name", "client", "client name", "company", "customer"),
    "client_email": ("client_email", "email", "client email", "customer email"),
    "contact_name": ("contact_name", "contact", "contact name", "attention"),
    "issue_date": ("issue_date", "issue date", "invoice date", "date"),
    "due_date": ("due_date", "due date", "due"),
    "amount": ("amount", "total", "amount due", "balance"),
    "description": ("description", "details", "memo", "notes"),
    "status": ("status",),
    "paid_on": ("paid_on", "paid on", "paid date", "date paid"),
}
REQUIRED = ("invoice_number", "client_name", "client_email", "due_date", "amount")
TEMPLATE_CSV = (
    "invoice_number,client_name,client_email,contact_name,issue_date,due_date,amount,"
    "description,status,paid_on\n"
    "INV-1001,Northwind Studio,accounts@northwind.example,Maria Santos,2026-12-01,2026-12-31,"
    "12500.00,Website maintenance (December),open,\n"
    "INV-1002,Bluefin Logistics,billing@bluefin.example,,2026-11-15,2026-11-30,"
    "4800.50,Route planning workshop,paid,2026-11-28\n"
)
DATE_FORMATS = ("%Y-%m-%d", "%m/%d/%Y", "%b %d, %Y", "%B %d, %Y", "%d %b %Y", "%d %B %Y")
MAX_AMOUNT = Decimal("999999999999.99")


class ImportFileError(ValueError):
    """The file as a whole cannot be read."""


@dataclass
class ImportRow:
    line: int
    values: dict[str, str]
    errors: list[str] = field(default_factory=list)
    new_client: bool = False
    parsed: dict[str, object] = field(default_factory=dict)

    @property
    def ok(self) -> bool:
        return not self.errors


@dataclass
class ImportReport:
    rows: list[ImportRow]
    new_clients: int
    imported: int = 0

    @property
    def valid(self) -> int:
        return sum(row.ok for row in self.rows)

    @property
    def invalid(self) -> int:
        return len(self.rows) - self.valid


def parse_date(text: str) -> date:
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(text.strip(), fmt).date()  # noqa: DTZ007
        except ValueError:
            continue
    raise ValueError(f'"{text}" is not a date. Use YYYY-MM-DD, for example 2026-12-31')


def parse_amount(text: str) -> Decimal:
    cleaned = "".join(ch for ch in text if ch.isdigit() or ch in ".-")
    try:
        value = Decimal(cleaned)
    except InvalidOperation:
        raise ValueError(f'"{text}" is not an amount') from None
    if value <= 0:
        raise ValueError("Amount must be more than zero")
    if value > MAX_AMOUNT or value.as_tuple().exponent < -2:  # type: ignore[operator]
        raise ValueError("Amount can have at most 2 decimal places")
    return value.quantize(Decimal("0.01"))


def _decode(raw: bytes) -> str:
    for encoding in ("utf-8-sig", "cp1252"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise ImportFileError("The file is not a readable text CSV")


def read_csv(raw: bytes, max_rows: int) -> list[ImportRow]:
    text = _decode(raw)
    if "\x00" in text:
        raise ImportFileError("The file is not a readable text CSV")
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    reader = csv.reader(io.StringIO(text), dialect)
    try:
        header = next(reader)
    except StopIteration:
        raise ImportFileError("The file is empty") from None
    except csv.Error as exc:
        raise ImportFileError(f"The CSV could not be read: {exc}") from None

    lookup = {alias: key for key, aliases in COLUMNS.items() for alias in aliases}
    mapping: dict[int, str] = {}
    for index, name in enumerate(header):
        key = lookup.get(name.strip().lower().replace("-", " ").replace("_", " ")) or lookup.get(
            name.strip().lower()
        )
        if key and key not in mapping.values():
            mapping[index] = key
    missing = [c for c in REQUIRED if c not in mapping.values()]
    if missing:
        raise ImportFileError(
            "Missing columns: " + ", ".join(missing) + ". Download the template to see the format."
        )

    rows: list[ImportRow] = []
    try:
        for line, record in enumerate(reader, start=2):
            if not any(cell.strip() for cell in record):
                continue
            if len(rows) >= max_rows:
                raise ImportFileError(f"The file has more than {max_rows:,} rows")
            values = {key: "" for key in COLUMNS}
            for index, key in mapping.items():
                if index < len(record):
                    values[key] = record[index].strip()[:2000]
            rows.append(ImportRow(line=line, values=values))
    except csv.Error as exc:
        raise ImportFileError(f"The CSV could not be read: {exc}") from None
    if not rows:
        raise ImportFileError("The file has no invoice rows")
    return rows


def validate_rows(session: Session, rows: list[ImportRow]) -> ImportReport:
    numbers_in_file: dict[str, int] = {}
    existing_numbers = {
        n.lower()
        for n in session.scalars(
            select(Invoice.number).where(
                func.lower(Invoice.number).in_([r.values["invoice_number"].lower() for r in rows])
            )
        )
    }
    clients_by_email = {
        c.email.lower(): c
        for c in session.scalars(
            select(Client).where(
                func.lower(Client.email).in_([r.values["client_email"].lower() for r in rows])
            )
        )
    }
    new_emails: set[str] = set()

    for row in rows:
        v, p = row.values, row.parsed
        for key in REQUIRED:
            if not v[key]:
                row.errors.append(f"{key.replace('_', ' ').capitalize()} is required")
        if row.errors:
            continue

        number = v["invoice_number"]
        if len(number) > 60:
            row.errors.append("Invoice number is longer than 60 characters")
        elif number.lower() in existing_numbers:
            row.errors.append(f"Invoice {number} already exists")
        elif number.lower() in numbers_in_file:
            row.errors.append(f"Invoice {number} is also on line {numbers_in_file[number.lower()]}")
        else:
            numbers_in_file[number.lower()] = row.line
        p["number"] = number

        try:
            email = validate_email(v["client_email"], check_deliverability=False).normalized
            p["email"] = email
        except EmailNotValidError:
            row.errors.append(f'"{v["client_email"]}" is not a valid email address')
            email = ""
        if len(v["client_name"]) > 160:
            row.errors.append("Client name is longer than 160 characters")
        p["client_name"] = v["client_name"]
        p["contact_name"] = v["contact_name"][:120] or None
        p["description"] = v["description"] or None

        try:
            p["amount"] = parse_amount(v["amount"])
        except ValueError as exc:
            row.errors.append(str(exc))
        try:
            p["due_date"] = parse_date(v["due_date"])
        except ValueError as exc:
            row.errors.append(f"Due date: {exc}")
        try:
            p["issue_date"] = parse_date(v["issue_date"]) if v["issue_date"] else None
        except ValueError as exc:
            row.errors.append(f"Issue date: {exc}")
        issue, due = p.get("issue_date"), p.get("due_date")
        if isinstance(issue, date) and isinstance(due, date) and due < issue:
            row.errors.append("Due date is before the issue date")

        status = (v["status"] or "open").lower()
        if status in {"unpaid", "outstanding", "sent", "overdue", "due"}:
            status = "open"
        if status not in {"open", "paid", "void"}:
            row.errors.append(f'Status "{v["status"]}" should be open, paid or void')
        p["status"] = status
        try:
            p["paid_on"] = parse_date(v["paid_on"]) if v["paid_on"] else None
        except ValueError as exc:
            row.errors.append(f"Paid on: {exc}")

        if row.ok and email.lower() not in clients_by_email:
            if email.lower() not in new_emails:
                row.new_client = True
                new_emails.add(email.lower())

    return ImportReport(rows=rows, new_clients=len(new_emails))


def save_rows(session: Session, report: ImportReport, today: date) -> int:
    """Save the valid rows. Returns how many invoices were created."""
    valid = [row for row in report.rows if row.ok]
    clients = {
        c.email.lower(): c
        for c in session.scalars(
            select(Client).where(
                func.lower(Client.email).in_([str(r.parsed["email"]).lower() for r in valid])
            )
        )
    }
    for row in valid:
        p = row.parsed
        email = str(p["email"])
        client = clients.get(email.lower())
        if client is None:
            client = Client(name=p["client_name"], contact_name=p["contact_name"], email=email)
            session.add(client)
            clients[email.lower()] = client
        due: date = p["due_date"]  # type: ignore[assignment]
        issue: date = p["issue_date"] or min(today, due)  # type: ignore[assignment]
        status = str(p["status"])
        session.add(
            Invoice(
                number=p["number"],
                client=client,
                issue_date=issue,
                due_date=due,
                amount=p["amount"],
                description=p["description"],
                status=status,
                due_state=due_state(due, today),
                paid_on=(p["paid_on"] or today) if status == "paid" else None,
            )
        )
    session.flush()
    report.imported = len(valid)
    return len(valid)
