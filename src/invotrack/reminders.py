"""The reminder schedule: which email an invoice should get today, and sending it.

Rules
- Only open invoices with reminders switched on are considered. Marking an invoice paid
  or void stops its reminders at once.
- Each step (3 days before, due date, 7 / 14 / 30 days late) is sent at most once per due
  date. A unique key in the email log enforces this in the database, so two overlapping
  runs can never send the same reminder twice.
- If the app was offline when a step was due, only the most recent step is sent; earlier
  missed steps are skipped instead of arriving out of order. A step is also skipped once a
  later step has gone out.
- A failed send is retried on the next run, up to MAX_ATTEMPTS times in total.
- Changing an invoice's due date starts a fresh schedule for the new date.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import and_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from invotrack.config import Settings
from invotrack.db.models import EmailLog, Invoice, ReminderRun, ReminderTemplate
from invotrack.db.session import Database
from invotrack.mailer import Mailer, MailError, OutgoingEmail

logger = logging.getLogger(__name__)

MAX_ATTEMPTS = 3
DUE_SOON_DAYS = 3


# ---------------------------------------------------------------------------- templates


@dataclass(frozen=True)
class Step:
    kind: str
    offset_days: int
    label: str
    tone: str
    subject: str
    body: str


DEFAULT_STEPS: tuple[Step, ...] = (
    Step(
        kind="before_due",
        offset_days=-3,
        label="3 days before due",
        tone="Friendly",
        subject="Friendly reminder: invoice {{ invoice_number }} is due on {{ due_date }}",
        body="""Hi {{ contact_name }},

I hope you're well. This is a quick heads-up that invoice {{ invoice_number }} for {{ amount }} is due on {{ due_date }}, in {{ days_until_due }} days.

If you've already arranged payment, thank you, and please ignore this note. If you need another copy of the invoice or have any questions, just reply to this email.

Kind regards,
{{ business_name }}""",
    ),
    Step(
        kind="due_today",
        offset_days=0,
        label="On the due date",
        tone="Polite",
        subject="Invoice {{ invoice_number }} is due today",
        body="""Hi {{ contact_name }},

Just a reminder that invoice {{ invoice_number }} for {{ amount }} is due today, {{ due_date }}.

If payment is already on its way, thank you. Otherwise, we'd appreciate it if you could arrange it today. Reply to this email if anything is unclear.

Kind regards,
{{ business_name }}""",
    ),
    Step(
        kind="overdue_7",
        offset_days=7,
        label="7 days overdue",
        tone="Firm",
        subject="Overdue: invoice {{ invoice_number }} ({{ amount }})",
        body="""Hi {{ contact_name }},

Our records show that invoice {{ invoice_number }} for {{ amount }}, due on {{ due_date }}, is now {{ days_overdue }} days overdue.

Please arrange payment at your earliest convenience. If there's an issue with the invoice, or you've already paid, please reply and let us know so we can update our records.

Thank you,
{{ business_name }}""",
    ),
    Step(
        kind="overdue_14",
        offset_days=14,
        label="14 days overdue",
        tone="Urgent",
        subject="Second notice: invoice {{ invoice_number }} is {{ days_overdue }} days overdue",
        body="""Hi {{ contact_name }},

We haven't yet received payment for invoice {{ invoice_number }} for {{ amount }}, which was due on {{ due_date }} and is now {{ days_overdue }} days overdue.

Please settle this balance within the next 7 days. If you're unable to pay in full, reply to this email and we'll be happy to discuss a payment plan.

Regards,
{{ business_name }}""",
    ),
    Step(
        kind="overdue_30",
        offset_days=30,
        label="30 days overdue",
        tone="Final notice",
        subject="Final notice: invoice {{ invoice_number }} is {{ days_overdue }} days overdue",
        body="""Hi {{ contact_name }},

This is a final notice regarding invoice {{ invoice_number }} for {{ amount }}, which was due on {{ due_date }} and is now {{ days_overdue }} days overdue.

Despite our earlier reminders, this balance remains unpaid. Please make payment immediately, or contact us within 5 business days to agree on a resolution. After that, we may need to pause further work until the account is settled.

Regards,
{{ business_name }}""",
    ),
)
STEPS_BY_KIND = {step.kind: step for step in DEFAULT_STEPS}

PLACEHOLDERS: dict[str, str] = {
    "client_name": "Company name",
    "contact_name": "Contact person (falls back to the company name)",
    "invoice_number": "Invoice number",
    "amount": "Amount with currency, for example ₱12,500.00",
    "issue_date": "Issue date",
    "due_date": "Due date",
    "days_until_due": "Days until the due date",
    "days_overdue": "Days past the due date",
    "description": "Invoice description",
    "business_name": "Your business name (from settings)",
}
_PLACEHOLDER = re.compile(r"\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}")


def unknown_placeholders(text: str) -> list[str]:
    return sorted({m.group(1) for m in _PLACEHOLDER.finditer(text)} - PLACEHOLDERS.keys())


def render(text: str, values: dict[str, str]) -> str:
    """Fill {{ placeholders }}. Plain substitution only: templates cannot run code."""
    return _PLACEHOLDER.sub(lambda m: values.get(m.group(1), m.group(0)), text)


CURRENCY_SYMBOLS = {"PHP": "₱", "USD": "$", "EUR": "€", "GBP": "£", "JPY": "¥", "AUD": "A$"}


def format_amount(amount: Decimal, currency: str) -> str:
    symbol = CURRENCY_SYMBOLS.get(currency)
    text = f"{amount:,.2f}"
    return f"{symbol}{text}" if symbol else f"{currency} {text}"


def format_date(value: date) -> str:
    return f"{value:%B} {value.day}, {value.year}"


def template_values(invoice: Invoice, today: date, settings: Settings) -> dict[str, str]:
    days = (today - invoice.due_date).days
    client = invoice.client
    return {
        "client_name": client.name,
        "contact_name": client.contact_name or client.name,
        "invoice_number": invoice.number,
        "amount": format_amount(invoice.amount, settings.currency),
        "issue_date": format_date(invoice.issue_date),
        "due_date": format_date(invoice.due_date),
        "days_until_due": str(max(0, -days)),
        "days_overdue": str(max(0, days)),
        "description": invoice.description or "",
        "business_name": settings.business_name,
    }


def ensure_templates(session: Session) -> None:
    """Create any missing default templates. Edited templates are left alone."""
    existing = set(session.scalars(select(ReminderTemplate.kind)))
    for step in DEFAULT_STEPS:
        if step.kind not in existing:
            session.add(
                ReminderTemplate(
                    kind=step.kind,
                    offset_days=step.offset_days,
                    subject=step.subject,
                    body=step.body,
                    enabled=True,
                )
            )


# ---------------------------------------------------------------------------- schedule


def due_state(due_date: date, today: date) -> str:
    days_left = (due_date - today).days
    if days_left < 0:
        return "overdue"
    if days_left == 0:
        return "due_today"
    if days_left <= DUE_SOON_DAYS:
        return "due_soon"
    return "upcoming"


def refresh_due_states(session: Session, today: date) -> None:
    """Mark every open invoice as upcoming, due soon, due today or overdue."""
    soon = today + timedelta(days=DUE_SOON_DAYS)
    rules = [
        ("overdue", Invoice.due_date < today),
        ("due_today", Invoice.due_date == today),
        ("due_soon", and_(Invoice.due_date > today, Invoice.due_date <= soon)),
        ("upcoming", Invoice.due_date > soon),
    ]
    for state, condition in rules:
        session.execute(
            update(Invoice)
            .where(Invoice.status == "open", condition, Invoice.due_state != state)
            .values(due_state=state)
        )


def current_step(due_date: date, today: date) -> Step | None:
    """The step that applies today, before checking whether it was already sent."""
    days = (today - due_date).days
    applicable = [s for s in DEFAULT_STEPS if s.offset_days <= days]
    if not applicable:
        return None
    return max(applicable, key=lambda s: s.offset_days)


def next_step(due_date: date, today: date) -> tuple[Step, date] | None:
    days = (today - due_date).days
    upcoming = [s for s in DEFAULT_STEPS if s.offset_days > days]
    if not upcoming:
        return None
    step = min(upcoming, key=lambda s: s.offset_days)
    return step, due_date + timedelta(days=step.offset_days)


def dedupe_key(invoice: Invoice, kind: str) -> str:
    return f"{invoice.id}:{kind}:{invoice.due_date.isoformat()}"


# ---------------------------------------------------------------------------- sending


@dataclass
class RunResult:
    checked: int = 0
    sent: int = 0
    failed: int = 0
    skipped: int = 0


class ReminderService:
    def __init__(self, db: Database, settings: Settings, mailer: Mailer) -> None:
        self.db = db
        self.settings = settings
        self.mailer = mailer

    # ------------------------------------------------------------------ the daily run

    def run(self, trigger: str = "schedule", today: date | None = None) -> ReminderRun:
        today = today or self.settings.today()
        with self.db.session() as session:
            run = ReminderRun(trigger=trigger, run_date=today)
            session.add(run)
            session.flush()
            run_id = run.id
        result = RunResult()
        error: str | None = None
        try:
            with self.db.session() as session:
                ensure_templates(session)
                refresh_due_states(session, today)
            with self.db.session() as session:
                ids = list(
                    session.scalars(
                        select(Invoice.id).where(
                            Invoice.status == "open", Invoice.reminders_paused.is_(False)
                        )
                    )
                )
            for invoice_id in ids:
                result.checked += 1
                outcome = self._process(invoice_id, today)
                if outcome == "sent":
                    result.sent += 1
                elif outcome == "failed":
                    result.failed += 1
                elif outcome == "skipped":
                    result.skipped += 1
        except Exception:
            logger.exception("Reminder run failed")
            error = "The run stopped because of an unexpected error. See the server log."
        with self.db.session() as session:
            run = session.get_one(ReminderRun, run_id)
            run.checked, run.sent = result.checked, result.sent
            run.failed, run.skipped = result.failed, result.skipped
            run.error = error
            run.finished_at = datetime.now(UTC)
        logger.info(
            "Reminder run %s: checked=%s sent=%s failed=%s skipped=%s",
            run_id, result.checked, result.sent, result.failed, result.skipped,
        )  # fmt: skip
        return run

    def _process(self, invoice_id: int, today: date) -> str:
        """Returns "sent", "failed", "skipped" (step not wanted) or "none" (nothing due)."""
        with self.db.session() as session:
            invoice = session.get(Invoice, invoice_id, options=[joinedload(Invoice.client)])
            if invoice is None or invoice.status != "open" or invoice.reminders_paused:
                return "none"
            step = current_step(invoice.due_date, today)
            if step is None:
                return "none"
            template = session.scalar(
                select(ReminderTemplate).where(ReminderTemplate.kind == step.kind)
            )
            if template is None or not template.enabled:
                return "skipped"
            # Skip a step once a later one went out for the same due date.
            later = [s.kind for s in DEFAULT_STEPS if s.offset_days > step.offset_days]
            if later and session.scalar(
                select(EmailLog.id).where(
                    EmailLog.dedupe_key.in_([dedupe_key(invoice, k) for k in later]),
                    EmailLog.status == "sent",
                )
            ):
                return "skipped"
            key = dedupe_key(invoice, step.kind)
            values = template_values(invoice, today, self.settings)
            subject = render(template.subject, values)
            body = render(template.body, values)
            to = invoice.client.email

        log_id = self._claim(invoice_id, step.kind, key, to, subject, body)
        if log_id is None:
            return "none"  # already sent, in progress, or out of retries
        return self._deliver(log_id, OutgoingEmail(to=to, subject=subject, body=body))

    def _claim(
        self, invoice_id: int, kind: str, key: str, to: str, subject: str, body: str
    ) -> int | None:
        """Reserve the right to send this step. Returns the log id, or None if taken."""
        try:
            with self.db.session() as session:
                log = EmailLog(
                    invoice_id=invoice_id,
                    kind=kind,
                    dedupe_key=key,
                    manual=False,
                    to_email=to,
                    subject=subject,
                    body=body,
                    status="sending",
                    attempts=1,
                )
                session.add(log)
                session.flush()
                return log.id
        except IntegrityError:
            pass
        # The step exists already. Retry it only if the last attempt failed.
        with self.db.session() as session:
            existing = session.scalar(select(EmailLog).where(EmailLog.dedupe_key == key))
            if existing is None or existing.status != "failed":
                return None
            claimed = session.execute(
                update(EmailLog)
                .where(
                    EmailLog.id == existing.id,
                    EmailLog.status == "failed",
                    EmailLog.attempts < MAX_ATTEMPTS,
                )
                .values(
                    status="sending",
                    attempts=EmailLog.attempts + 1,
                    to_email=to,
                    subject=subject,
                    body=body,
                    error=None,
                )
            )
            return existing.id if claimed.rowcount == 1 else None  # type: ignore[attr-defined]

    def _deliver(self, log_id: int, message: OutgoingEmail) -> str:
        error: str | None = None
        try:
            self.mailer.send(message)
        except MailError as exc:
            error = str(exc)
        except Exception:
            logger.exception("Unexpected error while sending email %s", log_id)
            error = "Unexpected error while sending"
        with self.db.session() as session:
            log = session.get_one(EmailLog, log_id)
            if error:
                log.status, log.error = "failed", error[:300]
            else:
                log.status, log.sent_at = "sent", datetime.now(UTC)
        return "failed" if error else "sent"

    # ------------------------------------------------------------------ by hand

    def send_now(self, invoice_id: int, kind: str | None = None) -> EmailLog:
        """Send a reminder immediately (button on the invoice page). Not deduplicated."""
        today = self.settings.today()
        with self.db.session() as session:
            invoice = session.get(Invoice, invoice_id, options=[joinedload(Invoice.client)])
            if invoice is None:
                raise LookupError("invoice")
            if invoice.status != "open":
                raise ValueError("Only open invoices can be reminded")
            if kind is None:
                step = current_step(invoice.due_date, today) or STEPS_BY_KIND["before_due"]
                kind = step.kind
            template = session.scalar(select(ReminderTemplate).where(ReminderTemplate.kind == kind))
            if template is None:
                raise ValueError("Unknown reminder type")
            values = template_values(invoice, today, self.settings)
            log = EmailLog(
                invoice_id=invoice.id,
                kind=kind,
                dedupe_key=None,
                manual=True,
                to_email=invoice.client.email,
                subject=render(template.subject, values),
                body=render(template.body, values),
                status="sending",
                attempts=1,
            )
            session.add(log)
            session.flush()
            log_id = log.id
            message = OutgoingEmail(to=log.to_email, subject=log.subject, body=log.body)
        self._deliver(log_id, message)
        with self.db.session() as session:
            return session.get_one(EmailLog, log_id)
