"""Turning database rows into API responses (shared by several routes)."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from invotrack.db.models import Client, EmailLog, Invoice, ReminderTemplate
from invotrack.reminders import DEFAULT_STEPS, current_step, dedupe_key
from invotrack.web.schemas import (
    ClientRef,
    EmailOut,
    InvoiceDetail,
    InvoiceOut,
    ReminderInfo,
    ScheduleStep,
)


def enabled_kinds(db: Session) -> set[str]:
    return set(db.scalars(select(ReminderTemplate.kind).where(ReminderTemplate.enabled)))


def build_schedule(
    invoice: Invoice, logs: Sequence[EmailLog], enabled: set[str], today: date
) -> list[ScheduleStep]:
    by_key = {log.dedupe_key: log for log in logs if log.dedupe_key}
    active = invoice.status == "open" and not invoice.reminders_paused
    now_step = current_step(invoice.due_date, today)
    steps: list[ScheduleStep] = []
    for step in DEFAULT_STEPS:
        when = invoice.due_date + timedelta(days=step.offset_days)
        log = by_key.get(dedupe_key(invoice, step.kind))
        is_enabled = step.kind in enabled
        if log is not None:
            state = log.status
        elif not active or not is_enabled:
            state = "skipped" if when <= today or not active else "upcoming"
        elif now_step is not None and step.kind == now_step.kind:
            state = "due"
        elif when < today:
            state = "skipped"
        else:
            state = "upcoming"
        steps.append(
            ScheduleStep(
                kind=step.kind,
                label=step.label,
                tone=step.tone,
                date=when,
                enabled=is_enabled,
                state=state,  # type: ignore[arg-type]
                sent_at=log.sent_at if log else None,
            )
        )
    return steps


def _next(invoice: Invoice, schedule: list[ScheduleStep]) -> ReminderInfo | None:
    if invoice.status != "open" or invoice.reminders_paused:
        return None
    for step in schedule:
        if step.enabled and step.state in {"due", "upcoming"}:
            return ReminderInfo(kind=step.kind, label=step.label, date=step.date)
    return None


def invoice_out(
    invoice: Invoice, logs: Sequence[EmailLog], enabled: set[str], today: date
) -> InvoiceOut:
    schedule = build_schedule(invoice, logs, enabled, today)
    sent = [log for log in logs if log.status == "sent"]
    return InvoiceOut(
        id=invoice.id,
        number=invoice.number,
        client=ClientRef.model_validate(invoice.client),
        issue_date=invoice.issue_date,
        due_date=invoice.due_date,
        amount=invoice.amount,
        description=invoice.description,
        status=invoice.status,  # type: ignore[arg-type]
        due_state=invoice.due_state,
        paid_on=invoice.paid_on,
        reminders_paused=invoice.reminders_paused,
        created_at=invoice.created_at,
        updated_at=invoice.updated_at,
        days_overdue=max(0, (today - invoice.due_date).days) if invoice.status == "open" else 0,
        reminders_sent=len(sent),
        last_reminder_at=max((log.sent_at for log in sent if log.sent_at), default=None),
        next_reminder=_next(invoice, schedule),
    )


def email_problems(db: Session, clients: Sequence[Client]) -> dict[int, str]:
    """Clients whose latest email to their current address failed."""
    latest = (
        select(
            Invoice.client_id,
            func.max(EmailLog.id).label("last_id"),
        )
        .join(EmailLog, EmailLog.invoice_id == Invoice.id)
        .where(
            Invoice.client_id.in_([c.id for c in clients]),
            EmailLog.status.in_(["sent", "failed"]),
        )
        .group_by(Invoice.client_id)
        .subquery()
    )
    rows = db.execute(
        select(latest.c.client_id, EmailLog.status, EmailLog.to_email, EmailLog.error).join(
            EmailLog, EmailLog.id == latest.c.last_id
        )
    )
    emails = {c.id: c.email.lower() for c in clients}
    problems: dict[int, str] = {}
    for client_id, status, to_email, error in rows:
        if status == "failed" and to_email.lower() == emails.get(client_id):
            problems[client_id] = error or "The last email to this address could not be sent"
    return problems


def invoices_out(db: Session, invoices: Sequence[Invoice], today: date) -> list[InvoiceOut]:
    ids = [inv.id for inv in invoices]
    logs: dict[int, list[EmailLog]] = defaultdict(list)
    if ids:
        for log in db.scalars(select(EmailLog).where(EmailLog.invoice_id.in_(ids))):
            logs[log.invoice_id].append(log)
    enabled = enabled_kinds(db)
    problems = email_problems(db, list({inv.client.id: inv.client for inv in invoices}.values()))
    items = [invoice_out(inv, logs[inv.id], enabled, today) for inv in invoices]
    for item in items:
        item.client.email_problem = problems.get(item.client.id)
    return items


def email_out(log: EmailLog) -> EmailOut:
    out = EmailOut.model_validate(log)
    if log.invoice is not None:
        out.invoice_number = log.invoice.number
        out.client_name = log.invoice.client.name
    return out


def invoice_detail(db: Session, invoice: Invoice, today: date) -> InvoiceDetail:
    logs = list(
        db.scalars(
            select(EmailLog)
            .where(EmailLog.invoice_id == invoice.id)
            .order_by(EmailLog.created_at.desc(), EmailLog.id.desc())
        )
    )
    enabled = enabled_kinds(db)
    base = invoice_out(invoice, logs, enabled, today)
    base.client.email_problem = email_problems(db, [invoice.client]).get(invoice.client.id)
    return InvoiceDetail(
        **base.model_dump(),
        emails=[EmailOut.model_validate(log) for log in logs],
        schedule=build_schedule(invoice, logs, enabled, today),
    )
