"""Request and response models. All input is validated here before it reaches the database."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    model_validator,
)


def _blank_to_none(value: str | None) -> str | None:
    return value or None


Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
OptionalText = Annotated[
    str | None,
    StringConstraints(strip_whitespace=True, max_length=2000),
    AfterValidator(_blank_to_none),
]
OptionalShort = Annotated[
    str | None,
    StringConstraints(strip_whitespace=True, max_length=120),
    AfterValidator(_blank_to_none),
]
Phone = Annotated[
    str | None,
    StringConstraints(strip_whitespace=True, max_length=40, pattern=r"^[0-9+()\-. /x]*$"),
    AfterValidator(_blank_to_none),
]
InvoiceNumber = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=60,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9\-_/.#]*$",
    ),
]
Money = Annotated[Decimal, Field(gt=0, max_digits=14, decimal_places=2)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ---------------------------------------------------------------------------- auth


class LoginIn(Strict):
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)


class SetupIn(Strict):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)


class PasswordIn(Strict):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=1, max_length=256)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    email: str


class ProfileOut(BaseModel):
    """The signed-in user's own account, for the profile page."""

    name: str
    email: str
    created_at: datetime
    last_login_at: datetime | None
    # Other browsers that are signed in to this account right now.
    other_sessions: int
    # In the public demo everyone shares one account, so it can't be edited.
    locked: bool


class ProfileIn(Strict):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    email: EmailStr
    # Needed to change the sign-in email, so a borrowed session can't take over the account.
    current_password: str | None = Field(default=None, max_length=256)


class DemoLogin(BaseModel):
    email: str
    password: str


class AuthState(BaseModel):
    setup_required: bool
    user: UserOut | None
    csrf_token: str | None
    version: str
    # Only in demo mode: the public sign-in for the fictional demo data.
    demo: DemoLogin | None = None


# ---------------------------------------------------------------------------- clients


class ClientIn(Strict):
    name: Name
    contact_name: OptionalShort = None
    email: EmailStr
    phone: Phone = None
    notes: OptionalText = None


class ClientRef(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    email: str
    email_problem: str | None = None


class ClientOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    contact_name: str | None
    email: str
    phone: str | None
    notes: str | None
    created_at: datetime
    invoice_count: int = 0
    open_count: int = 0
    outstanding: Decimal = Decimal("0")
    overdue_count: int = 0
    overdue_amount: Decimal = Decimal("0")
    paid_total: Decimal = Decimal("0")
    # Payment habit: average days paid after the due date (negative = early), over the
    # invoices that have a payment date. None until the first one is paid.
    avg_days_late: float | None = None
    paid_count: int = 0
    # Set when the latest email to the client's current address failed, so reminders
    # are probably not reaching them.
    email_problem: str | None = None


class ClientList(BaseModel):
    items: list[ClientOut]
    total: int


# ---------------------------------------------------------------------------- invoices


class InvoiceIn(Strict):
    number: InvoiceNumber
    client_id: int = Field(gt=0)
    issue_date: date
    due_date: date
    amount: Money
    description: OptionalText = None
    reminders_paused: bool = False

    @model_validator(mode="after")
    def _dates(self) -> InvoiceIn:
        if self.due_date < self.issue_date:
            raise ValueError("due_date: The due date can't be before the issue date")
        return self


class PayIn(Strict):
    paid_on: date | None = None


class RemindIn(Strict):
    kind: str | None = Field(default=None, max_length=20)


class ReminderInfo(BaseModel):
    kind: str
    label: str
    date: date
    enabled: bool = True


class EmailOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    invoice_id: int
    kind: str
    manual: bool
    to_email: str
    subject: str
    status: str
    error: str | None
    attempts: int
    created_at: datetime
    sent_at: datetime | None
    invoice_number: str | None = None
    client_name: str | None = None


class EmailDetail(EmailOut):
    body: str


class InvoiceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    number: str
    client: ClientRef
    issue_date: date
    due_date: date
    amount: Decimal
    description: str | None
    status: Literal["open", "paid", "void"]
    due_state: str
    paid_on: date | None
    reminders_paused: bool
    created_at: datetime
    updated_at: datetime
    days_overdue: int = 0
    reminders_sent: int = 0
    last_reminder_at: datetime | None = None
    next_reminder: ReminderInfo | None = None


class InvoiceDetail(InvoiceOut):
    emails: list[EmailOut] = []
    schedule: list[ScheduleStep] = []


class ScheduleStep(BaseModel):
    kind: str
    label: str
    tone: str
    date: date
    enabled: bool
    state: Literal["sent", "failed", "sending", "skipped", "upcoming", "due"]
    sent_at: datetime | None = None


class InvoiceCounts(BaseModel):
    all: int
    open: int
    overdue: int
    due_soon: int
    paid: int
    void: int


class InvoiceList(BaseModel):
    items: list[InvoiceOut]
    total: int
    counts: InvoiceCounts


# ---------------------------------------------------------------------------- reminders


class TemplateIn(Strict):
    subject: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    body: Annotated[str, StringConstraints(min_length=1, max_length=10_000)]
    enabled: bool = True


class PreviewIn(Strict):
    subject: str = Field(max_length=200)
    body: str = Field(max_length=10_000)


class TemplateOut(BaseModel):
    kind: str
    label: str
    tone: str
    offset_days: int
    subject: str
    body: str
    enabled: bool
    is_default: bool
    updated_at: datetime


class TemplatesOut(BaseModel):
    templates: list[TemplateOut]
    placeholders: dict[str, str]


class PreviewOut(BaseModel):
    subject: str
    body: str
    sample_invoice: str
    to_email: str


class RunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    trigger: str
    run_date: date
    started_at: datetime
    finished_at: datetime | None
    checked: int
    sent: int
    failed: int
    skipped: int
    error: str | None


class SchedulerOut(BaseModel):
    enabled: bool
    time: str
    timezone: str
    next_run_at: datetime | None
    runs: list[RunOut]


# ---------------------------------------------------------------------------- import


class ImportRowOut(BaseModel):
    line: int
    invoice_number: str
    client_name: str
    client_email: str
    due_date: str
    amount: str
    status: str
    new_client: bool
    errors: list[str]


class ImportOut(BaseModel):
    dry_run: bool
    total: int
    valid: int
    invalid: int
    new_clients: int
    imported: int
    rows: list[ImportRowOut]


# ---------------------------------------------------------------------------- dashboard


class MoneyCount(BaseModel):
    amount: Decimal
    count: int


class AgingBucket(BaseModel):
    key: str
    label: str
    amount: Decimal
    count: int


class LatePayer(BaseModel):
    client_id: int
    name: str
    overdue_amount: Decimal
    overdue_count: int
    oldest_days: int


class MonthPoint(BaseModel):
    month: str
    invoiced: Decimal
    collected: Decimal


class Dashboard(BaseModel):
    currency: str
    today: date
    outstanding: MoneyCount
    overdue: MoneyCount
    due_this_week: MoneyCount
    collected_30d: MoneyCount
    aging: list[AgingBucket]
    # How many different clients have something late.
    late_clients: int
    late_payers: list[LatePayer]
    upcoming: list[InvoiceOut]
    recent_emails: list[EmailOut]
    months: list[MonthPoint]
    last_run: RunOut | None
    next_run_at: datetime | None


# ---------------------------------------------------------------------------- settings


class SettingsOut(BaseModel):
    business_name: str
    currency: str
    timezone: str
    today: date
    scheduler_enabled: bool
    reminder_time: str
    smtp_host: str
    smtp_port: int
    smtp_security: str
    smtp_auth: bool
    mail_from: str
    mail_reply_to: str | None
    mail_is_test_inbox: bool
    demo_mode: bool
    secure_cookies: bool
    version: str


class TestEmailIn(Strict):
    to: EmailStr | None = None


InvoiceDetail.model_rebuild()
