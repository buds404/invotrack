"""Dashboard, CSV import and read-only settings."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import joinedload

from invotrack import __version__
from invotrack.csv_import import TEMPLATE_CSV, ImportFileError, read_csv, save_rows, validate_rows
from invotrack.db.models import Client, EmailLog, Invoice, ReminderRun
from invotrack.web.deps import DB, Ctx, CurrentUser
from invotrack.web.schemas import (
    AgingBucket,
    Dashboard,
    ImportOut,
    ImportRowOut,
    LatePayer,
    MoneyCount,
    MonthPoint,
    RunOut,
    SettingsOut,
)
from invotrack.web.views import email_out, invoices_out

router = APIRouter(prefix="/api", tags=["overview"])
ZERO = Decimal("0")


def _money_count(db: DB, *conditions) -> MoneyCount:  # type: ignore[no-untyped-def]
    amount, count = db.execute(
        select(func.coalesce(func.sum(Invoice.amount), 0), func.count(Invoice.id)).where(
            *conditions
        )
    ).one()
    return MoneyCount(amount=Decimal(amount), count=count)


def _month_start(day: date, back: int) -> date:
    month = day.month - back
    year = day.year
    while month <= 0:
        month += 12
        year -= 1
    return date(year, month, 1)


@router.get("/dashboard", response_model=Dashboard)
def dashboard(_: CurrentUser, ctx: Ctx, db: DB) -> Dashboard:
    ctx.fresh_states(db)
    today = ctx.settings.today()
    is_open = Invoice.status == "open"

    aging_defs = [
        ("current", "Not yet due", None, 0),
        ("1_6", "Under a week", 1, 6),
        ("7_30", "1 to 4 weeks", 7, 30),
        ("31_60", "1 to 2 months", 31, 60),
        ("61_plus", "Over 2 months", 61, None),
    ]
    aging: list[AgingBucket] = []
    for key, label, lo, hi in aging_defs:
        conditions = [is_open]
        if lo is None:
            conditions.append(Invoice.due_date >= today)
        else:
            conditions.append(Invoice.due_date <= today - timedelta(days=lo))
            if hi is not None:
                conditions.append(Invoice.due_date >= today - timedelta(days=hi))
        mc = _money_count(db, *conditions)
        aging.append(AgingBucket(key=key, label=label, amount=mc.amount, count=mc.count))

    late_rows = db.execute(
        select(
            Client.id,
            Client.name,
            func.sum(Invoice.amount),
            func.count(Invoice.id),
            func.min(Invoice.due_date),
        )
        .join(Invoice)
        .where(is_open, Invoice.due_date < today)
        .group_by(Client.id, Client.name)
        .order_by(func.sum(Invoice.amount).desc())
        .limit(5)
    ).all()
    late_payers = [
        LatePayer(
            client_id=cid,
            name=name,
            overdue_amount=Decimal(total),
            overdue_count=count,
            oldest_days=(today - oldest).days,
        )
        for cid, name, total, count, oldest in late_rows
    ]

    upcoming = list(
        db.scalars(
            select(Invoice)
            .options(joinedload(Invoice.client))
            .where(is_open, Invoice.due_date >= today)
            .order_by(Invoice.due_date, Invoice.id)
            .limit(6)
        )
    )
    emails = db.scalars(
        select(EmailLog)
        .options(joinedload(EmailLog.invoice).joinedload(Invoice.client))
        .order_by(EmailLog.created_at.desc(), EmailLog.id.desc())
        .limit(6)
    )

    first_month = _month_start(today, 5)
    invoiced: dict[str, Decimal] = defaultdict(lambda: ZERO)
    collected: dict[str, Decimal] = defaultdict(lambda: ZERO)
    for issue, amount in db.execute(
        select(Invoice.issue_date, Invoice.amount).where(
            Invoice.status != "void", Invoice.issue_date >= first_month
        )
    ):
        invoiced[f"{issue:%Y-%m}"] += Decimal(amount)
    for paid_on, amount in db.execute(
        select(Invoice.paid_on, Invoice.amount).where(
            Invoice.status == "paid", Invoice.paid_on >= first_month
        )
    ):
        collected[f"{paid_on:%Y-%m}"] += Decimal(amount)
    months = []
    for back in range(5, -1, -1):
        key = f"{_month_start(today, back):%Y-%m}"
        months.append(MonthPoint(month=key, invoiced=invoiced[key], collected=collected[key]))

    last_run = db.scalar(select(ReminderRun).order_by(ReminderRun.id.desc()).limit(1))
    return Dashboard(
        currency=ctx.settings.currency,
        today=today,
        outstanding=_money_count(db, is_open),
        overdue=_money_count(db, is_open, Invoice.due_date < today),
        due_this_week=_money_count(
            db, is_open, Invoice.due_date >= today, Invoice.due_date <= today + timedelta(days=7)
        ),
        collected_30d=_money_count(
            db, Invoice.status == "paid", Invoice.paid_on >= today - timedelta(days=30)
        ),
        aging=aging,
        late_clients=db.scalar(
            select(func.count(func.distinct(Invoice.client_id))).where(
                is_open, Invoice.due_date < today
            )
        )
        or 0,
        late_payers=late_payers,
        upcoming=invoices_out(db, upcoming, today),
        recent_emails=[email_out(e) for e in emails],
        months=months,
        last_run=RunOut.model_validate(last_run) if last_run else None,
        next_run_at=ctx.next_run_at(),
    )


# ---------------------------------------------------------------------------- import


@router.get("/import/template.csv", include_in_schema=True)
def import_template(_: CurrentUser) -> Response:
    return Response(
        TEMPLATE_CSV,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="invotrack-template.csv"'},
    )


@router.post("/import/invoices", response_model=ImportOut)
async def import_invoices(
    _: CurrentUser,
    ctx: Ctx,
    db: DB,
    file: Annotated[UploadFile, File()],
    dry_run: Annotated[bool, Query()] = True,
) -> ImportOut:
    """Check a CSV file (dry_run=true) or import its valid rows (dry_run=false)."""
    limit = ctx.settings.max_import_kb * 1024
    raw = await file.read(limit + 1)
    if len(raw) > limit:
        raise HTTPException(
            status_code=413, detail=f"The file is larger than {ctx.settings.max_import_kb} KB"
        )
    try:
        rows = read_csv(raw, ctx.settings.max_import_rows)
    except ImportFileError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    report = validate_rows(db, rows)
    if not dry_run:
        if report.valid == 0:
            raise HTTPException(status_code=422, detail="There are no valid rows to import")
        save_rows(db, report, ctx.settings.today())
    return ImportOut(
        dry_run=dry_run,
        total=len(report.rows),
        valid=report.valid,
        invalid=report.invalid,
        new_clients=report.new_clients,
        imported=report.imported,
        rows=[
            ImportRowOut(
                line=r.line,
                invoice_number=r.values["invoice_number"][:60],
                client_name=r.values["client_name"][:160],
                client_email=r.values["client_email"][:254],
                due_date=r.values["due_date"][:40],
                amount=r.values["amount"][:40],
                status=str(r.parsed.get("status") or r.values["status"] or "open")[:10],
                new_client=r.new_client,
                errors=r.errors,
            )
            for r in report.rows[:1000]
        ],
    )


# ---------------------------------------------------------------------------- settings


@router.get("/settings", response_model=SettingsOut)
def settings_info(_: CurrentUser, ctx: Ctx) -> SettingsOut:
    """Current configuration. Secrets are never included."""
    s = ctx.settings
    return SettingsOut(
        business_name=s.business_name,
        currency=s.currency,
        timezone=s.timezone,
        today=s.today(),
        scheduler_enabled=s.scheduler_enabled,
        reminder_time=f"{s.reminder_hour:02d}:{s.reminder_minute:02d}",
        smtp_host=s.smtp_host,
        smtp_port=s.smtp_port,
        smtp_security=s.smtp_security,
        smtp_auth=bool(s.smtp_username),
        mail_from=s.mail_from,
        mail_reply_to=s.mail_reply_to,
        mail_is_test_inbox=s.mail_is_test_inbox,
        demo_mode=s.demo_mode,
        secure_cookies=s.secure_cookies,
        version=__version__,
    )
