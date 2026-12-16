# InvoTrack

[![CI](https://github.com/buds404/invotrack/actions/workflows/ci.yml/badge.svg)](https://github.com/buds404/invotrack/actions/workflows/ci.yml)

**Invoice tracking that chases late payments for you.** InvoTrack checks every unpaid invoice each morning and sends a polite reminder at the right moment, firmer the longer it stays unpaid. It stops the moment you mark the invoice paid.

**Live demo: [invotrack-demo.onrender.com](https://invotrack-demo.onrender.com)** · sign-in details are on the login page, and the first visit after a quiet spell takes about a minute to wake up. All data is made up, no email is ever sent, and everything resets every night.

![Today: what is late and by how much, then the invoices that need you](docs/screenshots/dashboard.png)

## Why

Small businesses lose real money to invoices nobody follows up on. Following up by hand is awkward and easy to forget. InvoTrack does it on a schedule, keeps a record of every email, and puts what needs you first:

1. **Is anyone late, and by how much?** The Today screen opens with the late total and how old it is.
2. **What do I do about it?** A short list of late and due-today invoices, each with View and one-click Mark paid.
3. **What did the app already do?** Last night's reminder check: what it checked, sent and failed.
4. **How is the business doing?** Billed vs collected per month, who owes the most, and cash coming due this week.

## Features

- **Five reminder steps, each firmer than the last.**

  | When | Tone | Example subject |
  |---|---|---|
  | 3 days before the due date | Friendly | Friendly reminder: invoice INV-1042 is due on December 18, 2026 |
  | On the due date | Polite | Invoice INV-1042 is due today |
  | 7 days late | Firm | Overdue: invoice INV-1042 (₱18,500.00) |
  | 14 days late | Urgent | Second notice: invoice INV-1042 is 14 days overdue |
  | 30 days late | Final notice | Final notice: invoice INV-1042 is 30 days overdue |

- **Never the same reminder twice.** Each step is sent once per invoice. A unique key in the database enforces this, so even two overlapping runs can't send a duplicate. After downtime it sends only the most recent step, never a burst of old ones.
- **Payment habits.** Every client shows how late they usually pay ("Usually pays 8 days late"), worked out from their paid invoices.
- **Your profile.** Change your name, sign-in email (needs your current password) and password, see when you last signed in, and sign out other browsers.
- **Bounce warnings.** When the last email to a client fails, the client, their invoices and the Today list say so, with a shortcut to fix the address.
- **Editable emails** with a live preview and placeholders such as `{{ amount }}` or `{{ days_overdue }}`. Any step can be turned off.
- **CSV import** that checks every row before anything is saved, and creates clients from the email addresses in the file.
- **Late looks late.** Late money is split by how long it has been late, and late rows get louder with age: red text in the first weeks, a red-tinted row after a month, a solid red row after two.
- **Charts that answer a question:** late money by age, billed vs collected per month, and who owes the most.
- **Works on a phone.** Tables turn into compact lists, and the Today list comes right after the totals.
- **Safe to try.** Locally, every email goes to [Mailpit](https://mailpit.axllent.org/), a test inbox. The public demo sends nothing at all.

## Tech stack

| Layer | Built with |
|---|---|
| Back end | Python 3.11+, FastAPI, Pydantic, SQLAlchemy 2, Alembic |
| Database | PostgreSQL (SQLite for a quick try and for the public demo) |
| Scheduling | APScheduler, with a catch-up run if the app was off at reminder time |
| Front end | React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query |
| Security | Argon2id passwords, HttpOnly SameSite=Strict sessions, CSRF tokens, strict CSP, Host allow-list |
| Delivery | Docker Compose (app, PostgreSQL, Mailpit), GitHub Actions CI on Python 3.11 to 3.13 with SQLite and PostgreSQL, Render for the demo |

## Screenshots

| Invoices | Invoice detail and reminder schedule |
|---|---|
| ![Invoices](docs/screenshots/invoices.png) | ![Invoice detail](docs/screenshots/invoice.png) |
| **Clients and how they pay** | **A client whose emails bounce** |
| ![Clients](docs/screenshots/clients.png) | ![Client](docs/screenshots/client.png) |
| **Reminder emails, with live preview** | **CSV import with row-by-row checks** |
| ![Reminder emails](docs/screenshots/reminders.png) | ![CSV import](docs/screenshots/import.png) |
| **Email activity** | **New invoice** |
| ![Email activity](docs/screenshots/activity.png) | ![New invoice](docs/screenshots/new-invoice.png) |

On a phone:

| Today | Clients | Invoices |
|---|---|---|
| <img src="docs/screenshots/phone-today.png" width="260" alt="Today on a phone"> | <img src="docs/screenshots/phone-clients.png" width="260" alt="Clients on a phone"> | <img src="docs/screenshots/phone-invoices.png" width="260" alt="Invoices on a phone"> |

All screenshots use made-up demo data. No real company or person appears in this project.

## Quick start (Docker)

You need [Docker](https://docs.docker.com/get-docker/) with Docker Compose.

```bash
git clone https://github.com/buds404/invotrack.git
cd invotrack
./scripts/start.sh
```

The script creates a `.env` file with a random database password (first run only), then starts three containers: the app, PostgreSQL and Mailpit.

- Open **http://localhost:8000** and create your account. The first visit sets up the owner account.
- Open **http://localhost:8025** to see the reminder emails as they're sent.
- Want something to look at? Load the fictional demo data, then press **Run check now** on the Today screen:

  ```bash
  docker compose exec app invotrack demo
  ```

Port 8000 or 8025 already in use? Set `INVOTRACK_WEB_PORT` or `MAILPIT_WEB_PORT` in `.env`, for example `INVOTRACK_WEB_PORT=8100`.

On Windows without a shell, copy `.env.example` to `.env`, set `POSTGRES_PASSWORD` to a long random value, and run `docker compose up -d --build`.

## Going live with real email

Edit `.env`, then run `docker compose up -d` again. For example, Gmail with an [app password](https://support.google.com/accounts/answer/185833):

```ini
INVOTRACK_BUSINESS_NAME=Brightline Studio
INVOTRACK_MAIL_FROM=Brightline Studio <billing@yourdomain.com>
INVOTRACK_SMTP_HOST=smtp.gmail.com
INVOTRACK_SMTP_PORT=587
INVOTRACK_SMTP_SECURITY=starttls
INVOTRACK_SMTP_USERNAME=you@gmail.com
INVOTRACK_SMTP_PASSWORD=your-app-password
```

Use **Settings › Send test** in the app to check the connection before the next daily run.

## Configuration

Everything is set in `.env` (see [`.env.example`](.env.example) for the full list). Secrets are only ever read from there; the web app never shows or accepts them.

| Setting | Default | Meaning |
|---|---|---|
| `INVOTRACK_BUSINESS_NAME` | Your Business | Signs every reminder |
| `INVOTRACK_CURRENCY` | PHP | ISO currency code for all amounts |
| `INVOTRACK_TIMEZONE` | Asia/Manila | Decides what "today" is for due dates |
| `INVOTRACK_REMINDER_HOUR` / `_MINUTE` | 8 / 0 | When the daily check runs |
| `INVOTRACK_SCHEDULER_ENABLED` | true | Turn the daily check off (you can still run it by hand) |
| `INVOTRACK_SMTP_*`, `INVOTRACK_MAIL_FROM` | Mailpit | Where email is sent from |
| `INVOTRACK_SECURE_COOKIES` | false | Set to true when served over HTTPS |
| `INVOTRACK_ALLOWED_HOSTS` | localhost,127.0.0.1 | Host names the app answers to |

## Importing a CSV

Download the template from the **Import CSV** page, or use any spreadsheet with these columns (header names are flexible, so "Client", "Customer" and "Company" all work):

| Column | Required | Notes |
|---|---|---|
| `invoice_number` | Yes | Must be unique |
| `client_name` | Yes | |
| `client_email` | Yes | Clients are matched by this address |
| `due_date` | Yes | `2026-12-31`, `12/31/2026` or `Dec 31, 2026` |
| `amount` | Yes | `12500`, `12,500.00` or `₱12,500.00` |
| `issue_date`, `contact_name`, `description`, `status`, `paid_on` | No | `status` is open, paid or void |

The preview shows which rows are ready and exactly what's wrong with the others. Only valid rows are imported.

## How it works

```mermaid
flowchart LR
    A[Invoices<br/>by hand or CSV] --> B[(PostgreSQL)]
    C[Daily check<br/>APScheduler, 08:00] --> D{For each open invoice}
    D -->|mark| E[upcoming · due soon<br/>due today · overdue]
    D -->|which step applies today?| F{Already sent?}
    F -->|no| G[Fill in the template] --> H[SMTP<br/>Mailpit or your server]
    F -->|yes| I[Skip]
    H --> J[Email log]
    B --- D
```

| Part | Technology |
|---|---|
| API | Python 3.11+, FastAPI, Pydantic (interactive docs at `/api/docs`) |
| Database | PostgreSQL 17 with SQLAlchemy 2 and Alembic migrations (SQLite also works for a quick local try) |
| Scheduling | APScheduler, with a catch-up run if the app was off at reminder time |
| Email | Python's `smtplib`, Mailpit for testing |
| Web app | React 19, TypeScript, Tailwind CSS 4, TanStack Query |
| Packaging | Docker Compose, multi-stage image, non-root, read-only file system |

### Reminder rules

1. Only **open** invoices with reminders switched on are checked. Paid and void invoices are skipped.
2. The step that applies is the latest one whose day has arrived. For example, an invoice 9 days late gets the 7-day step.
3. Each step is sent **at most once per due date**. Changing an invoice's due date starts a fresh schedule.
4. A step is skipped if a later step was already sent, so emails never arrive out of order.
5. A failed send is retried at the next check, up to 3 attempts in total, and every attempt is logged.

## Security

- **Sign-in required** for everything except the health check. Passwords are hashed with Argon2id. Repeated failed sign-ins lock the email and IP address out for 15 minutes.
- **Session cookies** are HttpOnly and SameSite=Strict, and only a SHA-256 hash of the session token is stored. Changing your password signs out every other browser.
- **CSRF protection**: every change needs a per-session token sent in a header, which other websites can't read.
- **Input validation** on every request with Pydantic models; unknown fields are rejected. SQL is always parameterised. CSV files are size- and row-limited and checked line by line.
- **Templates can't run code**: placeholders are plain text substitution from a fixed list, and unknown placeholders are rejected when you save.
- **No header injection**: line breaks are stripped from every email header.
- **Secrets stay in `.env`**, which git ignores. The API never returns the SMTP or database password.
- **Strict HTTP headers**: Content-Security-Policy, no framing, no MIME sniffing, no referrer, and a Host allow-list against DNS rebinding.
- **Locked-down containers**: the app runs as a non-root user on a read-only file system with all Linux capabilities dropped. Only the app (port 8000) and the test inbox (8025) are published, and only on 127.0.0.1. The database isn't reachable from outside Docker.

## Public demo

`render.yaml` deploys a public demo to [Render](https://render.com) on the free plan. In demo mode (`INVOTRACK_DEMO_MODE=true`):

- The login page shows a shared demo sign-in. It only unlocks made-up data.
- **No email is ever sent**, whatever SMTP settings are present. Reminders are written to Email activity so visitors can read them.
- All data is wiped and refilled on every start and every night at 3 AM, so whatever visitors change disappears.
- Creating accounts and changing the password are refused.
- Data lives in a SQLite file inside the container. Nothing needs a separate database, and nothing expires.

To deploy your own: sign in to Render with GitHub, then open
[render.com/deploy?repo=https://github.com/buds404/invotrack](https://render.com/deploy?repo=https://github.com/buds404/invotrack) and press **Deploy Blueprint**. On the free plan the demo sleeps after 15 minutes without visitors, so the first visit after that takes about a minute. The live copy is at [invotrack-demo.onrender.com](https://invotrack-demo.onrender.com).

## Running without Docker

```bash
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
cd frontend && npm ci && npm run build && cd ..

export INVOTRACK_DATABASE_URL=sqlite:///./data/invotrack.db   # or a PostgreSQL URL
invotrack serve          # http://127.0.0.1:8000
```

Other commands: `invotrack migrate`, `invotrack remind` (run the check once), `invotrack demo`, `invotrack create-user --email you@example.com --name "Your Name"`.

For front-end development, run `npm run dev` in `frontend/` (it proxies `/api` to the running server).

## Tests

```bash
pytest                                   # 52 backend tests on SQLite
INVOTRACK_TEST_DATABASE_URL=postgresql+psycopg://user:pass@localhost/invotrack_test pytest   # same tests on PostgreSQL
cd frontend && npm test                  # front-end unit tests
```

CI runs the backend tests on Python 3.11, 3.12 and 3.13 against both SQLite and PostgreSQL, type-checks and builds the front end, and starts the full Docker stack to confirm that demo reminders reach Mailpit.

## Project layout

```
src/invotrack/
  reminders.py     the schedule, templates and sending (the core rules)
  csv_import.py    CSV parsing and row checks
  mailer.py        SMTP delivery
  security.py      password hashing, session tokens, sign-in throttling
  demo.py          demo data and the public demo mode
  db/              SQLAlchemy models and Alembic migrations
  web/             FastAPI app and API routes
frontend/src/      React web app
tests/             pytest suite
```

## License

MIT
