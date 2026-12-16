"""Clients and invoices."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import Select, case, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import joinedload
from starlette.concurrency import run_in_threadpool

from invotrack.db.models import Client, EmailLog, Invoice
from invotrack.reminders import STEPS_BY_KIND, due_state
from invotrack.web.deps import DB, Ctx, CurrentUser
from invotrack.web.schemas import (
    ClientIn,
    ClientList,
    ClientOut,
    EmailOut,
    InvoiceCounts,
    InvoiceDetail,
    InvoiceIn,
    InvoiceList,
    PayIn,
    RemindIn,
)
from invotrack.web.views import email_problems, invoice_detail, invoices_out

router = APIRouter(prefix="/api", tags=["clients and invoices"])


class FieldError(HTTPException):
    def __init__(self, status: int, field: str, message: str) -> None:
        super().__init__(status_code=status, detail=message)
        self.errors = {field: message}


def _like(q: str) -> str:
    escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped.lower()}%"


# ---------------------------------------------------------------------------- clients


def _client_stats():  # type: ignore[no-untyped-def]
    open_ = Invoice.status == "open"
    overdue = open_ & (Invoice.due_state == "overdue")
    return (
        func.count(Invoice.id).label("invoice_count"),
        func.count(case((open_, Invoice.id))).label("open_count"),
        func.coalesce(func.sum(case((open_, Invoice.amount))), 0).label("outstanding"),
        func.count(case((overdue, Invoice.id))).label("overdue_count"),
        func.coalesce(func.sum(case((overdue, Invoice.amount))), 0).label("overdue_amount"),
        func.coalesce(func.sum(case((Invoice.status == "paid", Invoice.amount))), 0).label(
            "paid_total"
        ),
    )


def _payment_habits(db: DB, client_ids: list[int]) -> dict[int, tuple[float, int]]:
    """Average days paid after the due date, and how many paid invoices that covers."""
    days: dict[int, list[int]] = {}
    rows = db.execute(
        select(Invoice.client_id, Invoice.due_date, Invoice.paid_on).where(
            Invoice.client_id.in_(client_ids),
            Invoice.status == "paid",
            Invoice.paid_on.is_not(None),
        )
    )
    for client_id, due, paid_on in rows:
        days.setdefault(client_id, []).append((paid_on - due).days)
    return {cid: (round(sum(d) / len(d), 1), len(d)) for cid, d in days.items()}


def _client_outs(db: DB, rows: list[tuple[Client, object]]) -> list[ClientOut]:
    clients = [client for client, _ in rows]
    habits = _payment_habits(db, [c.id for c in clients]) if clients else {}
    problems = email_problems(db, clients) if clients else {}
    items = []
    for client, stats in rows:
        out = _client_out(client, stats)
        out.avg_days_late, out.paid_count = habits.get(client.id, (None, 0))
        out.email_problem = problems.get(client.id)
        items.append(out)
    return items


def _client_out(client: Client, stats) -> ClientOut:  # type: ignore[no-untyped-def]
    out = ClientOut.model_validate(client)
    for key in (
        "invoice_count",
        "open_count",
        "outstanding",
        "overdue_count",
        "overdue_amount",
        "paid_total",
    ):
        setattr(out, key, getattr(stats, key))
    return out


@router.get("/clients", response_model=ClientList)
def list_clients(
    _: CurrentUser,
    ctx: Ctx,
    db: DB,
    q: str = Query(default="", max_length=100),
    sort: Literal["name", "outstanding", "overdue", "recent"] = "name",
) -> ClientList:
    ctx.fresh_states(db)
    query = (
        select(Client, *_client_stats())
        .outerjoin(Invoice, Invoice.client_id == Client.id)
        .group_by(Client.id)
    )
    if q.strip():
        pattern = _like(q.strip())
        query = query.where(
            or_(
                func.lower(Client.name).like(pattern, escape="\\"),
                func.lower(Client.email).like(pattern, escape="\\"),
                func.lower(func.coalesce(Client.contact_name, "")).like(pattern, escape="\\"),
            )
        )
    order = {
        "name": [func.lower(Client.name)],
        "outstanding": [
            func.coalesce(func.sum(case((Invoice.status == "open", Invoice.amount))), 0).desc()
        ],  # noqa: E501
        "overdue": [
            func.coalesce(
                func.sum(
                    case(
                        (
                            (Invoice.status == "open") & (Invoice.due_state == "overdue"),
                            Invoice.amount,
                        )
                    )
                ),
                0,
            ).desc()
        ],
        "recent": [Client.created_at.desc()],
    }[sort]
    rows = db.execute(query.order_by(*order, Client.id)).all()
    items = _client_outs(db, [(row[0], row) for row in rows])
    return ClientList(items=items, total=len(items))


def _get_client(db: DB, client_id: int) -> Client:
    client = db.get(Client, client_id)
    if client is None:
        raise HTTPException(status_code=404, detail="Client not found")
    return client


def _one_client_out(db: DB, client: Client) -> ClientOut:
    stats = db.execute(
        select(*_client_stats()).select_from(Invoice).where(Invoice.client_id == client.id)
    ).one()
    return _client_outs(db, [(client, stats)])[0]


@router.post("/clients", response_model=ClientOut, status_code=201)
def create_client(body: ClientIn, _: CurrentUser, db: DB) -> ClientOut:
    client = Client(**body.model_dump())
    db.add(client)
    db.flush()
    return _one_client_out(db, client)


@router.get("/clients/{client_id}", response_model=ClientOut)
def get_client(client_id: int, _: CurrentUser, ctx: Ctx, db: DB) -> ClientOut:
    ctx.fresh_states(db)
    return _one_client_out(db, _get_client(db, client_id))


@router.put("/clients/{client_id}", response_model=ClientOut)
def update_client(client_id: int, body: ClientIn, _: CurrentUser, db: DB) -> ClientOut:
    client = _get_client(db, client_id)
    for key, value in body.model_dump().items():
        setattr(client, key, value)
    db.flush()
    return _one_client_out(db, client)


@router.delete("/clients/{client_id}", status_code=204)
def delete_client(client_id: int, _: CurrentUser, db: DB) -> None:
    client = _get_client(db, client_id)
    if db.scalar(select(func.count(Invoice.id)).where(Invoice.client_id == client.id)):
        raise HTTPException(
            status_code=409,
            detail="This client has invoices. Delete or move their invoices first.",
        )
    db.delete(client)


# ---------------------------------------------------------------------------- invoices

SORTS = {
    "due_date": Invoice.due_date,
    "issue_date": Invoice.issue_date,
    "amount": Invoice.amount,
    "number": Invoice.number,
    "client": func.lower(Client.name),
    "created": Invoice.created_at,
}
View = Literal["all", "open", "overdue", "due_soon", "paid", "void"]


def _apply_view(query: Select, view: str) -> Select:  # type: ignore[type-arg]
    if view == "open":
        return query.where(Invoice.status == "open")
    if view == "overdue":
        return query.where(Invoice.status == "open", Invoice.due_state == "overdue")
    if view == "due_soon":
        return query.where(
            Invoice.status == "open", Invoice.due_state.in_(["due_today", "due_soon"])
        )  # noqa: E501
    if view in {"paid", "void"}:
        return query.where(Invoice.status == view)
    return query


@router.get("/invoices", response_model=InvoiceList)
def list_invoices(
    _: CurrentUser,
    ctx: Ctx,
    db: DB,
    view: View = "all",
    q: str = Query(default="", max_length=100),
    client_id: int | None = None,
    sort: Literal["due_date", "issue_date", "amount", "number", "client", "created"] = "due_date",
    order: Literal["asc", "desc"] = "asc",
    page: int = Query(default=1, ge=1, le=10_000),
    page_size: int = Query(default=25, ge=1, le=100),
) -> InvoiceList:
    ctx.fresh_states(db)
    base = select(Invoice).join(Client)
    if client_id:
        base = base.where(Invoice.client_id == client_id)
    if q.strip():
        pattern = _like(q.strip())
        base = base.where(
            or_(
                func.lower(Invoice.number).like(pattern, escape="\\"),
                func.lower(Client.name).like(pattern, escape="\\"),
                func.lower(Client.email).like(pattern, escape="\\"),
                func.lower(func.coalesce(Invoice.description, "")).like(pattern, escape="\\"),
            )
        )

    counts = {}
    for name in ("all", "open", "overdue", "due_soon", "paid", "void"):
        counts[name] = db.scalar(
            select(func.count()).select_from(_apply_view(base, name).subquery())
        )
    filtered = _apply_view(base, view)
    total = counts[view]
    column = SORTS[sort]
    ordering = column.desc() if order == "desc" else column.asc()
    invoices = list(
        db.scalars(
            filtered.options(joinedload(Invoice.client))
            .order_by(ordering, Invoice.id.desc() if order == "desc" else Invoice.id)
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    )
    return InvoiceList(
        items=invoices_out(db, invoices, ctx.settings.today()),
        total=total or 0,
        counts=InvoiceCounts(**{k: v or 0 for k, v in counts.items()}),
    )


def _get_invoice(db: DB, invoice_id: int) -> Invoice:
    invoice = db.get(Invoice, invoice_id, options=[joinedload(Invoice.client)])
    if invoice is None:
        raise HTTPException(status_code=404, detail="Invoice not found")
    return invoice


def _check_number(db: DB, number: str, exclude_id: int | None = None) -> None:
    query = select(Invoice.id).where(func.lower(Invoice.number) == number.lower())
    if exclude_id:
        query = query.where(Invoice.id != exclude_id)
    if db.scalar(query):
        raise FieldError(409, "number", f"Invoice {number} already exists")


def _check_client(db: DB, client_id: int) -> None:
    if db.get(Client, client_id) is None:
        raise FieldError(422, "client_id", "Choose a client")


@router.post("/invoices", response_model=InvoiceDetail, status_code=201)
def create_invoice(body: InvoiceIn, _: CurrentUser, ctx: Ctx, db: DB) -> InvoiceDetail:
    _check_number(db, body.number)
    _check_client(db, body.client_id)
    today = ctx.settings.today()
    invoice = Invoice(**body.model_dump(), status="open", due_state=due_state(body.due_date, today))
    db.add(invoice)
    try:
        db.flush()
    except IntegrityError:
        raise FieldError(409, "number", f"Invoice {body.number} already exists") from None
    db.refresh(invoice)
    return invoice_detail(db, invoice, today)


@router.get("/invoices/{invoice_id}", response_model=InvoiceDetail)
def get_invoice(invoice_id: int, _: CurrentUser, ctx: Ctx, db: DB) -> InvoiceDetail:
    ctx.fresh_states(db)
    return invoice_detail(db, _get_invoice(db, invoice_id), ctx.settings.today())


@router.put("/invoices/{invoice_id}", response_model=InvoiceDetail)
def update_invoice(
    invoice_id: int, body: InvoiceIn, _: CurrentUser, ctx: Ctx, db: DB
) -> InvoiceDetail:
    invoice = _get_invoice(db, invoice_id)
    _check_number(db, body.number, exclude_id=invoice.id)
    _check_client(db, body.client_id)
    today = ctx.settings.today()
    for key, value in body.model_dump().items():
        setattr(invoice, key, value)
    invoice.due_state = due_state(invoice.due_date, today)
    db.flush()
    db.refresh(invoice)
    return invoice_detail(db, invoice, today)


@router.post("/invoices/{invoice_id}/pay", response_model=InvoiceDetail)
def mark_paid(invoice_id: int, body: PayIn, _: CurrentUser, ctx: Ctx, db: DB) -> InvoiceDetail:
    invoice = _get_invoice(db, invoice_id)
    today = ctx.settings.today()
    paid_on = body.paid_on or today
    if paid_on > today:
        raise FieldError(422, "paid_on", "The payment date can't be in the future")
    invoice.status, invoice.paid_on = "paid", paid_on
    db.flush()
    return invoice_detail(db, invoice, today)


@router.post("/invoices/{invoice_id}/void", response_model=InvoiceDetail)
def void_invoice(invoice_id: int, _: CurrentUser, ctx: Ctx, db: DB) -> InvoiceDetail:
    invoice = _get_invoice(db, invoice_id)
    invoice.status, invoice.paid_on = "void", None
    db.flush()
    return invoice_detail(db, invoice, ctx.settings.today())


@router.post("/invoices/{invoice_id}/reopen", response_model=InvoiceDetail)
def reopen_invoice(invoice_id: int, _: CurrentUser, ctx: Ctx, db: DB) -> InvoiceDetail:
    invoice = _get_invoice(db, invoice_id)
    today = ctx.settings.today()
    invoice.status, invoice.paid_on = "open", None
    invoice.due_state = due_state(invoice.due_date, today)
    db.flush()
    return invoice_detail(db, invoice, today)


@router.delete("/invoices/{invoice_id}", status_code=204)
def delete_invoice(invoice_id: int, _: CurrentUser, db: DB) -> None:
    invoice = _get_invoice(db, invoice_id)
    for log in db.scalars(select(EmailLog).where(EmailLog.invoice_id == invoice.id)):
        db.delete(log)
    db.delete(invoice)


@router.post("/invoices/{invoice_id}/remind", response_model=EmailOut)
async def remind_now(invoice_id: int, body: RemindIn, _: CurrentUser, ctx: Ctx) -> EmailOut:
    """Send a reminder for this invoice right away, using the step that applies today."""
    if body.kind is not None and body.kind not in STEPS_BY_KIND:
        raise FieldError(422, "kind", "Unknown reminder type")
    try:
        log = await run_in_threadpool(ctx.reminders.send_now, invoice_id, body.kind)
    except LookupError:
        raise HTTPException(status_code=404, detail="Invoice not found") from None
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    return EmailOut.model_validate(log)
