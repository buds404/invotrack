"""Reminder templates, the daily run, and the email log."""

from __future__ import annotations

import threading
from datetime import timedelta
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import joinedload
from starlette.concurrency import run_in_threadpool

from invotrack.db.models import Client, EmailLog, Invoice, ReminderRun, ReminderTemplate
from invotrack.mailer import MailError, OutgoingEmail
from invotrack.reminders import (
    DEFAULT_STEPS,
    PLACEHOLDERS,
    STEPS_BY_KIND,
    ensure_templates,
    render,
    template_values,
    unknown_placeholders,
)
from invotrack.web.deps import DB, Ctx, CurrentUser
from invotrack.web.routes_data import FieldError, _like
from invotrack.web.schemas import (
    EmailDetail,
    PreviewIn,
    PreviewOut,
    RunOut,
    SchedulerOut,
    TemplateIn,
    TemplateOut,
    TemplatesOut,
    TestEmailIn,
)
from invotrack.web.views import email_out

router = APIRouter(prefix="/api", tags=["reminders"])
_run_lock = threading.Lock()


def _template_out(template: ReminderTemplate) -> TemplateOut:
    step = STEPS_BY_KIND[template.kind]
    return TemplateOut(
        kind=template.kind,
        label=step.label,
        tone=step.tone,
        offset_days=step.offset_days,
        subject=template.subject,
        body=template.body,
        enabled=template.enabled,
        is_default=template.subject == step.subject and template.body == step.body,
        updated_at=template.updated_at,
    )


def _get_template(db: DB, kind: str) -> ReminderTemplate:
    if kind not in STEPS_BY_KIND:
        raise HTTPException(status_code=404, detail="Unknown reminder step")
    ensure_templates(db)
    db.flush()
    return db.scalars(select(ReminderTemplate).where(ReminderTemplate.kind == kind)).one()


@router.get("/reminders/templates", response_model=TemplatesOut)
def list_templates(_: CurrentUser, db: DB) -> TemplatesOut:
    ensure_templates(db)
    db.flush()
    by_kind = {t.kind: t for t in db.scalars(select(ReminderTemplate))}
    return TemplatesOut(
        templates=[_template_out(by_kind[s.kind]) for s in DEFAULT_STEPS],
        placeholders=PLACEHOLDERS,
    )


def _check_placeholders(subject: str, body: str) -> None:
    errors = {}
    for field, text in (("subject", subject), ("body", body)):
        unknown = unknown_placeholders(text)
        if unknown:
            errors[field] = "Unknown placeholder: " + ", ".join(
                "{{ " + name + " }}" for name in unknown
            )
    if errors:
        exc = FieldError(422, next(iter(errors)), next(iter(errors.values())))
        exc.errors = errors
        raise exc


@router.put("/reminders/templates/{kind}", response_model=TemplateOut)
def update_template(kind: str, body: TemplateIn, _: CurrentUser, db: DB) -> TemplateOut:
    template = _get_template(db, kind)
    _check_placeholders(body.subject, body.body)
    template.subject = " ".join(body.subject.split())
    template.body = body.body.replace("\r\n", "\n").strip()
    template.enabled = body.enabled
    db.flush()
    return _template_out(template)


@router.post("/reminders/templates/{kind}/reset", response_model=TemplateOut)
def reset_template(kind: str, _: CurrentUser, db: DB) -> TemplateOut:
    template = _get_template(db, kind)
    step = STEPS_BY_KIND[kind]
    template.subject, template.body = step.subject, step.body
    db.flush()
    return _template_out(template)


@router.post("/reminders/templates/{kind}/preview", response_model=PreviewOut)
def preview_template(kind: str, body: PreviewIn, _: CurrentUser, ctx: Ctx, db: DB) -> PreviewOut:
    """Fill the template with a real open invoice (or an example) to show how it reads."""
    if kind not in STEPS_BY_KIND:
        raise HTTPException(status_code=404, detail="Unknown reminder step")
    step = STEPS_BY_KIND[kind]
    settings = ctx.settings
    today = settings.today()
    invoice = db.scalar(
        select(Invoice)
        .options(joinedload(Invoice.client))
        .where(Invoice.status == "open")
        .order_by(Invoice.due_date.desc())
        .limit(1)
    )
    if invoice is None:
        invoice = Invoice(
            number="INV-1042",
            issue_date=today - timedelta(days=30),
            due_date=today,
            amount=Decimal("18500.00"),
            description="Brand refresh, phase 1",
            client=Client(
                name="Northwind Studio",
                contact_name="Maria Santos",
                email="accounts@northwind.example",
            ),
        )
    # Show the email as it would read on the day this step goes out.
    send_day = invoice.due_date + timedelta(days=step.offset_days)
    values = template_values(invoice, send_day, settings)
    return PreviewOut(
        subject=render(" ".join(body.subject.split()), values),
        body=render(body.body, values),
        sample_invoice=invoice.number,
        to_email=invoice.client.email,
    )


# ---------------------------------------------------------------------------- runs


@router.get("/reminders/runs", response_model=SchedulerOut)
def runs(_: CurrentUser, ctx: Ctx, db: DB) -> SchedulerOut:
    s = ctx.settings
    rows = db.scalars(select(ReminderRun).order_by(ReminderRun.id.desc()).limit(15))
    return SchedulerOut(
        enabled=s.scheduler_enabled,
        time=f"{s.reminder_hour:02d}:{s.reminder_minute:02d}",
        timezone=s.timezone,
        next_run_at=ctx.next_run_at(),
        runs=[RunOut.model_validate(r) for r in rows],
    )


@router.post("/reminders/run", response_model=RunOut)
async def run_now(_: CurrentUser, ctx: Ctx) -> RunOut:
    """Run the daily check now. Reminders already sent are never sent again."""
    if not _run_lock.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="A reminder run is already in progress")
    try:
        run = await run_in_threadpool(ctx.reminders.run, "manual")
    finally:
        _run_lock.release()
    return RunOut.model_validate(run)


# ---------------------------------------------------------------------------- email log


@router.get("/emails")
def list_emails(
    _: CurrentUser,
    db: DB,
    status: Literal["all", "sent", "failed", "sending"] = "all",
    q: str = Query(default="", max_length=100),
    invoice_id: int | None = None,
    page: int = Query(default=1, ge=1, le=10_000),
    page_size: int = Query(default=25, ge=1, le=100),
) -> dict:
    query = select(EmailLog).join(Invoice).join(Client)
    if status != "all":
        query = query.where(EmailLog.status == status)
    if invoice_id:
        query = query.where(EmailLog.invoice_id == invoice_id)
    if q.strip():
        pattern = _like(q.strip())
        query = query.where(
            or_(
                func.lower(Invoice.number).like(pattern, escape="\\"),
                func.lower(Client.name).like(pattern, escape="\\"),
                func.lower(EmailLog.to_email).like(pattern, escape="\\"),
                func.lower(EmailLog.subject).like(pattern, escape="\\"),
            )
        )
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    counts = dict(
        db.execute(select(EmailLog.status, func.count()).group_by(EmailLog.status)).tuples().all()
    )
    rows = db.scalars(
        query.options(joinedload(EmailLog.invoice).joinedload(Invoice.client))
        .order_by(EmailLog.created_at.desc(), EmailLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return {
        "items": [email_out(r).model_dump(mode="json") for r in rows],
        "total": total,
        "counts": {
            "all": sum(counts.values()),
            "sent": counts.get("sent", 0),
            "failed": counts.get("failed", 0),
            "sending": counts.get("sending", 0),
        },
    }


@router.get("/emails/{email_id}", response_model=EmailDetail)
def get_email(email_id: int, _: CurrentUser, db: DB) -> EmailDetail:
    log = db.get(
        EmailLog, email_id, options=[joinedload(EmailLog.invoice).joinedload(Invoice.client)]
    )
    if log is None:
        raise HTTPException(status_code=404, detail="Email not found")
    out = EmailDetail.model_validate(log)
    out.invoice_number, out.client_name = log.invoice.number, log.invoice.client.name
    return out


@router.post("/settings/test-email", status_code=200)
async def test_email(body: TestEmailIn, signed: CurrentUser, ctx: Ctx) -> dict[str, str]:
    """Send a short test message, to check the email settings."""
    to = str(body.to or signed.user.email)
    if ctx.settings.demo_mode:
        return {"detail": "This is the demo, so no email was sent"}
    message = OutgoingEmail(
        to=to,
        subject=f"InvoTrack test email from {ctx.settings.business_name}",
        body=(
            "This is a test message from InvoTrack.\n\n"
            "If you can read this, your email settings work and reminders can be delivered."
        ),
    )
    try:
        await run_in_threadpool(ctx.reminders.mailer.send, message)
    except MailError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from None
    return {"detail": f"Test email sent to {to}"}
