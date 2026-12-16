from .conftest import add_invoice

GOOD = (
    "Invoice Number,Client,Email,Due Date,Amount,Status,Paid On\n"
    'INV-10,Northwind,ap@northwind.example,2026-12-31,"₱12,500.00",open,\n'
    "INV-11,Northwind,ap@northwind.example,12/01/2026,800,paid,2026-12-02\n"
    'INV-12,Bluefin,billing@bluefin.example,"Dec 20, 2026",99.5,,\n'
)


def upload(client, text, dry_run=True, name="invoices.csv"):
    return client.post(
        "/api/import/invoices",
        params={"dry_run": str(dry_run).lower()},
        files={"file": (name, text.encode(), "text/csv")},
    )


def test_preview_then_import(client):
    preview = upload(client, GOOD).json()
    assert (preview["total"], preview["valid"], preview["invalid"], preview["new_clients"]) == (
        3,
        3,
        0,
        2,
    )
    assert client.get("/api/invoices").json()["total"] == 0  # dry run saves nothing

    done = upload(client, GOOD, dry_run=False).json()
    assert done["imported"] == 3
    invoices = {i["number"]: i for i in client.get("/api/invoices").json()["items"]}
    assert invoices["INV-10"]["amount"] == "12500.00"
    assert invoices["INV-11"]["status"] == "paid" and invoices["INV-11"]["paid_on"] == "2026-12-02"
    assert invoices["INV-12"]["due_date"] == "2026-12-20"
    assert len(client.get("/api/clients").json()["items"]) == 2

    # Importing again finds the duplicates.
    again = upload(client, GOOD).json()
    assert again["valid"] == 0 and "already exists" in again["rows"][0]["errors"][0]


def test_row_errors(client, db):
    add_invoice(db, "OLD-1", __import__("datetime").date(2026, 12, 1))
    text = (
        "invoice_number,client_name,client_email,issue_date,due_date,amount,status\n"
        "OLD-1,A,a@a.example,,2026-12-31,10,open\n"
        "N-1,A,not-an-email,,2026-12-31,10,open\n"
        "N-2,A,a@a.example,,31/12/2026,10,open\n"
        "N-3,A,a@a.example,,2026-12-31,-4,open\n"
        "N-4,A,a@a.example,2026-12-31,2026-12-01,10,open\n"
        "N-5,A,a@a.example,,2026-12-31,10,maybe\n"
        "N-6,,a@a.example,,2026-12-31,10,open\n"
        "N-7,A,a@a.example,,2026-12-31,10,open\n"
        "N-7,A,a@a.example,,2026-12-31,10,open\n"
    )
    rows = upload(client, text).json()["rows"]
    errors = [r["errors"] for r in rows]
    assert "already exists" in errors[0][0]
    assert "valid email" in errors[1][0]
    assert "not a date" in errors[2][0]
    assert "more than zero" in errors[3][0]
    assert "before the issue date" in errors[4][0]
    assert "open, paid or void" in errors[5][0]
    assert "required" in errors[6][0]
    assert errors[7] == [] and "also on line" in errors[8][0]


def test_file_problems(client):
    assert upload(client, "").status_code == 422
    assert "Missing columns" in upload(client, "a,b\n1,2\n").json()["detail"]
    assert upload(client, "\x00\x01binary").status_code == 422
    big = "invoice_number,client_name,client_email,due_date,amount\n" + "x" * (3 * 1024 * 1024)
    assert upload(client, big).status_code == 413


def test_template_download(client):
    response = client.get("/api/import/template.csv")
    assert response.status_code == 200 and response.text.startswith("invoice_number,")
    assert upload(client, response.text).json()["valid"] == 2
