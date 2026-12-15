from datetime import timedelta

import pytest
from sqlalchemy import select

from invotrack.db.models import EmailLog, Invoice, ReminderTemplate
from invotrack.reminders import (
    ReminderService,
    current_step,
    due_state,
    format_amount,
    render,
    unknown_placeholders,
)

from .conftest import TODAY, add_invoice


@pytest.fixture
def service(db, settings, mailer):
    from invotrack.reminders import ensure_templates

    with db.session() as session:
        ensure_templates(session)
    return ReminderService(db, settings, mailer)


def days(n: int):
    return TODAY + timedelta(days=n)


def logs(db):
    with db.session() as session:
        return list(session.scalars(select(EmailLog).order_by(EmailLog.id)))


@pytest.mark.parametrize(
    ("offset", "state"),
    [
        (10, "upcoming"),
        (4, "upcoming"),
        (3, "due_soon"),
        (1, "due_soon"),
        (0, "due_today"),
        (-1, "overdue"),
    ],
)
def test_due_state(offset, state):
    assert due_state(days(offset), TODAY) == state


@pytest.mark.parametrize(
    ("due_in", "kind"),
    [
        (5, None),
        (3, "before_due"),
        (1, "before_due"),
        (0, "due_today"),
        (-6, "due_today"),
        (-7, "overdue_7"),
        (-13, "overdue_7"),
        (-14, "overdue_14"),
        (-30, "overdue_30"),
        (-400, "overdue_30"),
    ],
)
def test_current_step(due_in, kind):
    step = current_step(days(due_in), TODAY)
    assert (step.kind if step else None) == kind


def test_sends_each_step_once(service, db, mailer):
    add_invoice(db, "A-1", days(3))
    add_invoice(db, "A-2", TODAY, email="two@client.example")
    add_invoice(db, "A-3", days(-7), email="three@client.example")
    add_invoice(db, "A-4", days(10), email="four@client.example")  # nothing yet

    run = service.run(today=TODAY)
    assert (run.checked, run.sent, run.failed) == (4, 3, 0)
    assert sorted(m.to for m in mailer.sent) == [
        "pay@client.example",
        "three@client.example",
        "two@client.example",
    ]
    # A second run the same day (or an overlapping one) sends nothing new.
    again = service.run(today=TODAY)
    assert again.sent == 0
    assert len(mailer.sent) == 3


def test_reminder_text_is_filled_in(service, db, mailer):
    add_invoice(db, "INV-77", days(-14), amount="12500.50")
    service.run(today=TODAY)
    message = mailer.sent[0]
    assert "INV-77" in message.subject and "14 days overdue" in message.subject
    assert "₱12,500.50" in message.body
    assert "Hi Casey" in message.body
    assert "Acme Consulting" in message.body
    assert "{{" not in message.body


def test_escalates_over_time(service, db, mailer):
    add_invoice(db, "B-1", TODAY)
    kinds = []
    for day in range(-5, 45):
        before = len(mailer.sent)
        service.run(today=days(day))
        if len(mailer.sent) > before:
            kinds.append((day, logs(db)[-1].kind))
    assert kinds == [
        (-3, "before_due"),
        (0, "due_today"),
        (7, "overdue_7"),
        (14, "overdue_14"),
        (30, "overdue_30"),
    ]


def test_missed_steps_are_not_sent_late(service, db, mailer):
    # The app was off for weeks: only the latest step goes out.
    add_invoice(db, "C-1", days(-20))
    service.run(today=TODAY)
    assert [log.kind for log in logs(db)] == ["overdue_14"]


def test_paid_void_and_paused_invoices_get_nothing(service, db, mailer):
    add_invoice(db, "D-1", days(-7), status="paid")
    add_invoice(db, "D-2", days(-7), status="void", email="v@client.example")
    add_invoice(db, "D-3", days(-7), paused=True, email="p@client.example")
    run = service.run(today=TODAY)
    assert run.sent == 0 and mailer.sent == []


def test_marking_paid_stops_reminders(service, db, mailer):
    invoice_id = add_invoice(db, "E-1", days(-1))
    service.run(today=TODAY)
    assert len(mailer.sent) == 1
    with db.session() as session:
        session.get(Invoice, invoice_id).status = "paid"
    service.run(today=days(6))
    assert len(mailer.sent) == 1


def test_disabled_step_is_skipped(service, db, mailer):
    with db.session() as session:
        template = session.scalar(
            select(ReminderTemplate).where(ReminderTemplate.kind == "overdue_7")
        )
        template.enabled = False
    add_invoice(db, "F-1", days(-8))
    run = service.run(today=TODAY)
    assert run.sent == 0 and run.skipped == 1


def test_failed_send_is_retried_then_gives_up(service, db, mailer):
    add_invoice(db, "G-1", days(-7))
    mailer.fail_next = 5
    assert service.run(today=TODAY).failed == 1
    [log] = logs(db)
    assert log.status == "failed" and "ConnectionRefusedError" in log.error
    assert service.run(today=TODAY).failed == 1  # attempt 2
    assert service.run(today=TODAY).failed == 1  # attempt 3
    assert service.run(today=TODAY).failed == 0  # no more attempts
    assert logs(db)[0].attempts == 3
    mailer.fail_next = 0


def test_retry_succeeds(service, db, mailer):
    add_invoice(db, "G-2", days(-7))
    mailer.fail_next = 1
    service.run(today=TODAY)
    service.run(today=TODAY)
    [log] = logs(db)
    assert log.status == "sent" and log.attempts == 2 and len(mailer.sent) == 1


def test_new_due_date_starts_a_new_schedule(service, db, mailer):
    invoice_id = add_invoice(db, "H-1", TODAY)
    service.run(today=TODAY)
    with db.session() as session:
        session.get(Invoice, invoice_id).due_date = days(10)
    service.run(today=days(10))
    assert [log.kind for log in logs(db)] == ["due_today", "due_today"]


def test_manual_send_is_logged_and_does_not_block_automatic(service, db, mailer):
    invoice_id = add_invoice(db, "I-1", days(-7))
    log = service.send_now(invoice_id)
    assert log.manual and log.status == "sent" and log.kind == "overdue_7"
    assert service.run(today=TODAY).sent == 1


def test_run_marks_due_states(service, db):
    invoice_id = add_invoice(db, "J-1", days(2))
    with db.session() as session:
        session.get(Invoice, invoice_id).due_state = "upcoming"
    service.run(today=days(3))
    with db.session() as session:
        assert session.get(Invoice, invoice_id).due_state == "overdue"


def test_render_is_plain_substitution():
    assert render("Hi {{ name }} {{other}}", {"name": "{{ other }}"}) == "Hi {{ other }} {{other}}"
    assert unknown_placeholders("{{ amount }} {{ __class__ }} {{ nope }}") == ["__class__", "nope"]


def test_format_amount():
    from decimal import Decimal

    assert format_amount(Decimal("1234.5"), "PHP") == "₱1,234.50"
    assert format_amount(Decimal("10"), "CHF") == "CHF 10.00"
