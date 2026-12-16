from datetime import timedelta

from .conftest import PASSWORD, TODAY, add_invoice


def make_client(client, **overrides):
    body = {"name": "Northwind Studio", "contact_name": "Maria", "email": "ap@northwind.example"}
    body.update(overrides)
    response = client.post("/api/clients", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def make_invoice(client, client_id, **overrides):
    body = {
        "number": "INV-1",
        "client_id": client_id,
        "issue_date": str(TODAY - timedelta(days=30)),
        "due_date": str(TODAY - timedelta(days=8)),
        "amount": "2500.00",
        "description": "Consulting",
    }
    body.update(overrides)
    return client.post("/api/invoices", json=body)


# ---------------------------------------------------------------------------- auth


def test_first_run_setup_then_login(anon):
    state = anon.get("/api/auth/state").json()
    assert state["setup_required"] and state["user"] is None

    weak = anon.post(
        "/api/auth/setup", json={"name": "B", "email": "b@example.com", "password": "short"}
    )
    assert weak.status_code == 422

    ok = anon.post(
        "/api/auth/setup", json={"name": "B", "email": "B@Example.com", "password": PASSWORD}
    )
    assert ok.status_code == 201
    cookie = ok.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie

    # Setup only works once.
    again = anon.post(
        "/api/auth/setup", json={"name": "X", "email": "x@example.com", "password": PASSWORD}
    )
    assert again.status_code == 409

    anon.cookies.clear()
    assert anon.get("/api/dashboard").status_code == 401
    bad = anon.post(
        "/api/auth/login", json={"email": "b@example.com", "password": "wrong password!"}
    )
    assert bad.status_code == 401
    good = anon.post("/api/auth/login", json={"email": "b@example.com", "password": PASSWORD})
    assert good.status_code == 200 and good.json()["user"]["email"] == "b@example.com"


def test_login_lockout(anon):
    anon.post("/api/auth/setup", json={"name": "B", "email": "b@example.com", "password": PASSWORD})
    anon.cookies.clear()
    for _ in range(5):
        anon.post("/api/auth/login", json={"email": "b@example.com", "password": "nope nope nope"})
    locked = anon.post("/api/auth/login", json={"email": "b@example.com", "password": PASSWORD})
    assert locked.status_code == 429 and "Retry-After" in locked.headers


def test_writes_need_csrf_token(client):
    token = client.headers.pop("X-CSRF-Token")
    assert (
        client.post("/api/clients", json={"name": "A", "email": "a@a.example"}).status_code == 403
    )
    client.headers["X-CSRF-Token"] = "wrong"
    assert (
        client.post("/api/clients", json={"name": "A", "email": "a@a.example"}).status_code == 403
    )
    client.headers["X-CSRF-Token"] = token
    assert (
        client.post("/api/clients", json={"name": "A", "email": "a@a.example"}).status_code == 201
    )


def test_logout_ends_session(client):
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/clients").status_code == 401


def test_change_password(client):
    wrong = client.post(
        "/api/auth/password", json={"current_password": "x", "new_password": "another good one"}
    )
    assert wrong.status_code == 400
    ok = client.post(
        "/api/auth/password",
        json={"current_password": PASSWORD, "new_password": "another good one"},
    )
    assert ok.status_code == 204


def test_profile_shows_and_edits_the_account(client):
    profile = client.get("/api/auth/profile").json()
    assert profile["other_sessions"] == 0 and profile["locked"] is False
    assert profile["last_login_at"] is not None

    renamed = client.patch(
        "/api/auth/profile", json={"name": "  Buddy  ", "email": profile["email"]}
    )
    assert renamed.status_code == 200 and renamed.json()["name"] == "Buddy"

    # A new sign-in email needs the current password.
    no_pw = client.patch("/api/auth/profile", json={"name": "Buddy", "email": "new@example.com"})
    assert no_pw.status_code == 400
    moved = client.patch(
        "/api/auth/profile",
        json={"name": "Buddy", "email": "New@Example.com", "current_password": PASSWORD},
    )
    assert moved.status_code == 200 and moved.json()["email"] == "new@example.com"
    assert client.get("/api/auth/state").json()["user"]["email"] == "new@example.com"

    extra = client.patch(
        "/api/auth/profile", json={"name": "B", "email": "new@example.com", "is_admin": True}
    )
    assert extra.status_code == 422


def test_wrong_passwords_lock_the_profile(client):
    body = {"name": "B", "email": "other@example.com", "current_password": "wrong one!"}
    for _ in range(5):
        assert client.patch("/api/auth/profile", json=body).status_code == 400
    body["current_password"] = PASSWORD
    assert client.patch("/api/auth/profile", json=body).status_code == 429


def test_sign_out_other_browsers(client, app):
    from fastapi.testclient import TestClient

    email = client.get("/api/auth/profile").json()["email"]
    with TestClient(app, base_url="http://localhost") as other:
        login = other.post("/api/auth/login", json={"email": email, "password": PASSWORD})
        assert login.status_code == 200
        assert client.get("/api/auth/profile").json()["other_sessions"] == 1
        done = client.post("/api/auth/sign-out-others")
        assert done.status_code == 200 and done.json()["other_sessions"] == 0
        assert other.get("/api/clients").status_code == 401
    assert client.get("/api/clients").status_code == 200


def test_security_headers_and_hosts(anon, app):
    response = anon.get("/api/health")
    assert response.headers["x-frame-options"] == "DENY"
    assert "default-src 'self'" in response.headers["content-security-policy"]
    from fastapi.testclient import TestClient

    with TestClient(app, base_url="http://evil.example") as other:
        assert other.get("/api/health").status_code == 400


# ---------------------------------------------------------------------------- clients


def test_client_validation(client):
    response = client.post("/api/clients", json={"name": " ", "email": "not-an-email"})
    assert response.status_code == 422
    errors = response.json()["errors"]
    assert errors["email"] == "Enter a valid email address"
    assert "name" in errors
    extra = client.post(
        "/api/clients", json={"name": "A", "email": "a@a.example", "is_admin": True}
    )
    assert extra.status_code == 422


def test_client_crud_and_stats(client):
    c = make_client(client)
    assert make_invoice(client, c["id"]).status_code == 201
    listed = client.get("/api/clients").json()["items"][0]
    assert listed["invoice_count"] == 1 and listed["overdue_count"] == 1
    assert listed["outstanding"] == "2500.00"

    updated = client.put(
        f"/api/clients/{c['id']}", json={"name": "Northwind", "email": "new@northwind.example"}
    )
    assert updated.json()["email"] == "new@northwind.example"
    # Clients with invoices cannot be deleted.
    assert client.delete(f"/api/clients/{c['id']}").status_code == 409
    other = make_client(client, name="Temp", email="t@t.example")
    assert client.delete(f"/api/clients/{other['id']}").status_code == 204


def test_search_escapes_wildcards(client):
    make_client(client, name="100% Pure", email="p@p.example")
    make_client(client, name="Other", email="o@o.example")
    names = [c["name"] for c in client.get("/api/clients", params={"q": "%"}).json()["items"]]
    assert names == ["100% Pure"]


# ---------------------------------------------------------------------------- invoices


def test_invoice_lifecycle(client, mailer):
    c = make_client(client)
    created = make_invoice(client, c["id"])
    assert created.status_code == 201
    invoice = created.json()
    assert invoice["due_state"] == "overdue" and invoice["days_overdue"] == 8
    assert invoice["next_reminder"]["kind"] == "overdue_7"
    assert [s["state"] for s in invoice["schedule"]] == [
        "skipped",
        "skipped",
        "due",
        "upcoming",
        "upcoming",
    ]

    dup = make_invoice(client, c["id"], number="inv-1")
    assert dup.status_code == 409 and dup.json()["errors"]["number"]

    sent = client.post(f"/api/invoices/{invoice['id']}/remind", json={})
    assert sent.status_code == 200 and sent.json()["status"] == "sent"
    assert mailer.sent[-1].to == "ap@northwind.example"

    future = client.post(
        f"/api/invoices/{invoice['id']}/pay", json={"paid_on": str(TODAY + timedelta(days=1))}
    )
    assert future.status_code == 422
    paid = client.post(f"/api/invoices/{invoice['id']}/pay", json={})
    assert paid.json()["status"] == "paid" and paid.json()["next_reminder"] is None
    assert client.post(f"/api/invoices/{invoice['id']}/remind", json={}).status_code == 409

    reopened = client.post(f"/api/invoices/{invoice['id']}/reopen")
    assert reopened.json()["status"] == "open"
    assert client.delete(f"/api/invoices/{invoice['id']}").status_code == 204
    assert client.get(f"/api/invoices/{invoice['id']}").status_code == 404


def test_invoice_validation(client):
    c = make_client(client)
    bad_dates = make_invoice(client, c["id"], due_date=str(TODAY - timedelta(days=40)))
    assert bad_dates.status_code == 422 and "due_date" in bad_dates.json()["errors"]
    assert make_invoice(client, c["id"], amount="-5").status_code == 422
    assert make_invoice(client, c["id"], amount="1.234").status_code == 422
    assert make_invoice(client, c["id"], number="<script>").status_code == 422
    missing = make_invoice(client, 9999)
    assert missing.status_code == 422 and "client_id" in missing.json()["errors"]


def test_invoice_list_views_sort_and_paging(client, db):
    for i, due in enumerate([-10, -1, 0, 2, 20]):
        add_invoice(db, f"L-{i}", TODAY + timedelta(days=due), amount=str(100 * (i + 1)))
    add_invoice(db, "L-paid", TODAY, status="paid")
    data = client.get("/api/invoices").json()
    assert data["counts"] == {
        "all": 6,
        "open": 5,
        "overdue": 2,
        "due_soon": 2,
        "paid": 1,
        "void": 0,
    }
    overdue = client.get("/api/invoices", params={"view": "overdue"}).json()
    assert [i["number"] for i in overdue["items"]] == ["L-0", "L-1"]
    by_amount = client.get(
        "/api/invoices", params={"sort": "amount", "order": "desc", "page_size": 2}
    ).json()
    assert [i["number"] for i in by_amount["items"]] == ["L-paid", "L-4"] and by_amount[
        "total"
    ] == 6
    assert client.get("/api/invoices", params={"sort": "drop table"}).status_code == 422


# ---------------------------------------------------------------------------- reminders


def test_templates_edit_preview_reset(client):
    templates = client.get("/api/reminders/templates").json()
    assert [t["kind"] for t in templates["templates"]] == [
        "before_due",
        "due_today",
        "overdue_7",
        "overdue_14",
        "overdue_30",
    ]
    assert "amount" in templates["placeholders"]

    bad = client.put(
        "/api/reminders/templates/due_today", json={"subject": "Hi {{ secret }}", "body": "x"}
    )
    assert bad.status_code == 422 and "secret" in bad.json()["errors"]["subject"]

    ok = client.put(
        "/api/reminders/templates/due_today",
        json={
            "subject": "Pay {{ invoice_number }}",
            "body": "Amount: {{ amount }}",
            "enabled": False,
        },
    )
    assert ok.status_code == 200 and not ok.json()["is_default"] and not ok.json()["enabled"]

    preview = client.post(
        "/api/reminders/templates/due_today/preview",
        json={"subject": "Pay {{ invoice_number }}", "body": "Amount: {{ amount }}"},
    ).json()
    assert preview["subject"] == "Pay INV-1042" and preview["body"] == "Amount: ₱18,500.00"

    reset = client.post("/api/reminders/templates/due_today/reset").json()
    assert reset["is_default"]
    assert (
        client.put("/api/reminders/templates/nope", json={"subject": "a", "body": "b"}).status_code
        == 404
    )


def test_manual_run_and_email_log(client, db, mailer):
    add_invoice(db, "R-1", TODAY)
    run = client.post("/api/reminders/run").json()
    assert run["sent"] == 1 and run["trigger"] == "manual"
    emails = client.get("/api/emails").json()
    assert emails["total"] == 1 and emails["items"][0]["invoice_number"] == "R-1"
    detail = client.get(f"/api/emails/{emails['items'][0]['id']}").json()
    assert "due today" in detail["body"]
    runs = client.get("/api/reminders/runs").json()
    assert runs["runs"][0]["sent"] == 1 and runs["time"] == "08:00"


def test_test_email(client, mailer):
    response = client.post("/api/settings/test-email", json={})
    assert response.status_code == 200 and mailer.sent[-1].to == "boss@example.com"
    mailer.fail_next = 1
    assert client.post("/api/settings/test-email", json={}).status_code == 502


# ---------------------------------------------------------------------------- overview


def test_dashboard(client, db):
    add_invoice(db, "D-1", TODAY - timedelta(days=45), amount="5000", email="late@x.example")
    add_invoice(db, "D-2", TODAY - timedelta(days=5), amount="1000", email="late@x.example")
    add_invoice(db, "D-3", TODAY + timedelta(days=4), amount="700")
    add_invoice(db, "D-4", TODAY - timedelta(days=5), amount="300", status="paid")
    data = client.get("/api/dashboard").json()
    assert data["outstanding"] == {"amount": "6700.00", "count": 3}
    assert data["overdue"] == {"amount": "6000.00", "count": 2}
    assert data["due_this_week"]["count"] == 1
    buckets = {b["key"]: b["count"] for b in data["aging"]}
    assert buckets == {"current": 1, "1_6": 1, "7_30": 0, "31_60": 1, "61_plus": 0}
    assert data["late_payers"][0]["overdue_amount"] == "6000.00"
    assert data["late_payers"][0]["oldest_days"] == 45
    assert data["late_clients"] == 1
    assert len(data["months"]) == 6


def test_settings_never_show_secrets(client):
    data = client.get("/api/settings").json()
    assert "smtp_password" not in data and data["mail_is_test_inbox"] is True


def test_spa_fallback_and_api_404(anon):
    assert anon.get("/invoices/12").status_code == 200
    assert anon.get("/api/nope").status_code == 404


def test_client_payment_habit(client, db):
    paid_late = add_invoice(db, "H-1", TODAY - timedelta(days=30))
    paid_early = add_invoice(db, "H-2", TODAY - timedelta(days=10))
    add_invoice(db, "H-3", TODAY + timedelta(days=5))  # open: not counted
    client.post(
        f"/api/invoices/{paid_late}/pay",
        json={"paid_on": str(TODAY - timedelta(days=18))},  # 12 days late
    )
    client.post(
        f"/api/invoices/{paid_early}/pay",
        json={"paid_on": str(TODAY - timedelta(days=12))},  # 2 days early
    )
    row = client.get("/api/clients").json()["items"][0]
    assert row["avg_days_late"] == 5.0 and row["paid_count"] == 2
    assert client.get(f"/api/clients/{row['id']}").json()["avg_days_late"] == 5.0


def test_failed_email_flags_the_client_until_the_address_changes(client, db, mailer):
    invoice_id = add_invoice(db, "F-1", TODAY)
    mailer.fail_next = 1
    client.post("/api/reminders/run")
    row = client.get("/api/clients").json()["items"][0]
    assert row["email_problem"]
    detail = client.get(f"/api/invoices/{invoice_id}").json()
    assert detail["client"]["email_problem"] == row["email_problem"]
    listed = client.get("/api/invoices").json()["items"][0]
    assert listed["client"]["email_problem"] == row["email_problem"]

    body = {"name": "Client Co", "email": "fixed@client.example"}
    client.put(f"/api/clients/{row['id']}", json=body)
    assert client.get(f"/api/clients/{row['id']}").json()["email_problem"] is None
