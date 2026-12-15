import { clsx } from "clsx";
import { AlertTriangle, CalendarCheck2, ChevronRight, CircleCheck, Mail, MailX, Plus, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { InvoiceStatusBadge } from "../components/InvoiceBits";
import { useNewInvoice } from "../components/Layout";
import { MonthlyChart } from "../components/MonthlyChart";
import { useToast } from "../components/Toast";
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, Skeleton } from "../components/ui";
import { formatDateTime, formatMoney, formatShortDate, plural, relativeDay, timeAgo } from "../lib/format";
import { useDashboard, useRunNow } from "../lib/queries";
import { STEP_SHORT } from "../lib/status";
import type { Dashboard } from "../lib/types";

function Metric({
  label,
  amount,
  currency,
  hint,
  to,
  tone,
}: {
  label: string;
  amount: string;
  currency: string;
  hint: ReactNode;
  to: string;
  tone?: "bad" | "soon" | "ok";
}) {
  const nonzero = Number(amount) > 0;
  return (
    <Link
      to={to}
      className="group rounded-xl bg-surface p-5 shadow-card transition-colors hover:bg-subtle"
    >
      <div className="text-[13px] font-medium text-ink-3">{label}</div>
      <div
        className={clsx(
          "tabular mt-1 truncate text-[28px] leading-[34px] font-semibold tracking-[-0.025em]",
          tone === "bad" && nonzero && "text-bad",
        )}
      >
        {formatMoney(amount, currency, { cents: false })}
      </div>
      <div className="mt-1 flex items-center justify-between text-[13px] text-ink-3">
        <span>{hint}</span>
        <ChevronRight className="size-4 text-ink-4" />
      </div>
    </Link>
  );
}

function OverdueBanner({ data }: { data: Dashboard }) {
  const navigate = useNavigate();
  if (!data.overdue.count) return null;
  return (
    <Card className="mb-6 flex flex-wrap items-center gap-4 p-5">
      <AlertTriangle className="size-5 shrink-0 text-bad" strokeWidth={2} />
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-semibold">
          {formatMoney(data.overdue.amount, data.currency)} is overdue across {plural(data.overdue.count, "invoice")}
        </div>
        <div className="mt-0.5 text-[13px] text-ink-3">
          Reminders go out automatically and get firmer at 7, 14 and 30 days. Mark an invoice paid to stop them.
        </div>
      </div>
      <Button onClick={() => navigate("/invoices?view=overdue")}>Review overdue</Button>
    </Card>
  );
}

function Aging({ data }: { data: Dashboard }) {
  const max = Math.max(1, ...data.aging.map((b) => Number(b.amount)));
  return (
    <ul className="space-y-4 p-5">
      {data.aging.map((bucket, index) => {
        const value = Number(bucket.amount);
        return (
          <li key={bucket.key}>
            <div className="mb-2 flex items-baseline justify-between gap-3 text-[14px]">
              <span className="text-ink-2">{bucket.label}</span>
              <span className="tabular">
                <span className="font-medium">{formatMoney(bucket.amount, data.currency, { cents: false })}</span>
                <span className="text-ink-4"> · {bucket.count}</span>
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-fill">
              <div
                className={clsx("h-full rounded-full", index === 0 ? "bg-ink-4" : index === 1 ? "bg-[#ff9500]" : "bg-[#ff3b30]")}
                style={{ width: `${value ? Math.max(2, (value / max) * 100) : 0}%` }}
              />
            </div>
          </li>
        );
      })}
      <li className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-ink-4" /> Not yet due
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-[#ff9500]" /> Up to 30 days late
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-[#ff3b30]" /> Over 30 days late
        </span>
      </li>
    </ul>
  );
}

function LatePayers({ data }: { data: Dashboard }) {
  if (!data.late_payers.length) {
    return (
      <EmptyState icon={<CircleCheck className="size-5" />} title="Nobody is late" className="py-10">
        Every client is paying on time.
      </EmptyState>
    );
  }
  return (
    <table className="w-full text-[13px]">
      <thead>
        <tr className="text-left text-[12px] text-ink-3">
          <th className="px-5 py-3 font-medium">Client</th>
          <th className="py-3 text-right font-medium">Overdue</th>
          <th className="px-5 py-3 text-right font-medium">Oldest</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line border-t border-line">
        {data.late_payers.map((payer, i) => (
          <tr key={payer.client_id} className="relative text-[14px] hover:bg-subtle">
            <td className="px-5 py-3">
              <Link to={`/clients/${payer.client_id}`} className="flex items-center gap-2.5 after:absolute after:inset-0">
                <span className="tabular w-4 text-[13px] text-ink-4">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{payer.name}</span>
                  <span className="block text-[12px] text-ink-3">{plural(payer.overdue_count, "invoice")}</span>
                </span>
              </Link>
            </td>
            <td className="tabular py-3 text-right font-medium text-bad">
              {formatMoney(payer.overdue_amount, data.currency, { cents: false })}
            </td>
            <td className="tabular px-5 py-3 text-right text-ink-2">{payer.oldest_days} days</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Upcoming({ data }: { data: Dashboard }) {
  if (!data.upcoming.length) {
    return (
      <EmptyState icon={<CalendarCheck2 className="size-5" />} title="Nothing coming due" className="py-10">
        Open invoices with a future due date appear here.
      </EmptyState>
    );
  }
  return (
    <ul className="divide-y divide-line">
      {data.upcoming.map((invoice) => (
        <li key={invoice.id} className="relative flex items-center gap-3 px-5 py-3 hover:bg-subtle">
          <div className="w-10 shrink-0 text-center leading-tight">
            <div className="text-[11px] font-semibold text-bad uppercase">{formatShortDate(invoice.due_date).split(" ")[0]}</div>
            <div className="tabular text-[18px] font-medium">{formatShortDate(invoice.due_date).split(" ")[1]}</div>
          </div>
          <Link to={`/invoices/${invoice.id}`} className="min-w-0 flex-1 after:absolute after:inset-0">
            <div className="truncate text-[14px] font-medium">{invoice.client.name}</div>
            <div className="truncate text-[13px] text-ink-3">
              {invoice.number} · {relativeDay(data.today, invoice.due_date)}
            </div>
          </Link>
          <div className="flex flex-col items-end gap-1">
            <div className="tabular text-[14px] font-medium">{formatMoney(invoice.amount, data.currency)}</div>
            <InvoiceStatusBadge invoice={invoice} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function RecentEmails({ data }: { data: Dashboard }) {
  if (!data.recent_emails.length) {
    return (
      <EmptyState icon={<Mail className="size-5" />} title="No reminders sent yet" className="py-10">
        The daily check sends the first reminders 3 days before an invoice is due.
      </EmptyState>
    );
  }
  return (
    <ul className="divide-y divide-line">
      {data.recent_emails.map((email) => (
        <li key={email.id} className="relative flex items-center gap-3 px-5 py-3 hover:bg-subtle">
          {email.status === "failed" ? (
            <MailX className="size-[18px] shrink-0 text-bad" strokeWidth={1.75} />
          ) : (
            <Mail className="size-[18px] shrink-0 text-brand-600" strokeWidth={1.75} />
          )}
          <Link to={`/invoices/${email.invoice_id}`} className="min-w-0 flex-1 after:absolute after:inset-0">
            <div className="truncate text-[14px]">
              <span className="font-medium">{email.client_name}</span>
              <span className="text-ink-3"> · {STEP_SHORT[email.kind]}</span>
            </div>
            <div className="truncate text-[13px] text-ink-3">{email.subject}</div>
          </Link>
          <div className="shrink-0 text-right text-[13px] text-ink-3">
            {email.status === "failed" ? <Badge tone="bad">Failed</Badge> : timeAgo(email.sent_at ?? email.created_at)}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function DashboardPage() {
  const { data, isLoading } = useDashboard();
  const newInvoice = useNewInvoice();
  const run = useRunNow();
  const toast = useToast();

  const todayLabel = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(new Date());

  return (
    <>
      <PageHeader
        title="Summary"
        description={todayLabel}
        actions={
          <Button
            icon={<RefreshCw className="size-3.5" />}
            loading={run.isPending}
            onClick={() =>
              run.mutate(undefined, {
                onSuccess: (r) =>
                  toast(
                    r.sent || r.failed
                      ? `Check complete: ${plural(r.sent, "reminder")} sent${r.failed ? `, ${r.failed} failed` : ""}`
                      : "Check complete: no reminders were due",
                  ),
                onError: (e) => toast(e.message, "bad"),
              })
            }
          >
            Run check now
          </Button>
        }
      />

      {isLoading || !data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-[118px] rounded-xl" />
          ))}
        </div>
      ) : data.outstanding.count === 0 && data.collected_30d.count === 0 && data.months.every((m) => Number(m.invoiced) === 0) ? (
        <Card>
          <EmptyState
            icon={<Plus className="size-5" />}
            title="Add your first invoice"
            action={
              <div className="flex gap-2">
                <Button variant="primary" onClick={() => newInvoice()}>
                  New invoice
                </Button>
                <Link to="/import">
                  <Button>Import a CSV</Button>
                </Link>
              </div>
            }
          >
            Add invoices by hand or import them from a spreadsheet. InvoTrack checks them every morning and sends the
            reminders for you.
          </EmptyState>
        </Card>
      ) : (
        <>
          <OverdueBanner data={data} />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              label="Outstanding"
              amount={data.outstanding.amount}
              currency={data.currency}
              hint={plural(data.outstanding.count, "open invoice")}
              to="/invoices?view=open"
            />
            <Metric
              label="Overdue"
              tone="bad"
              amount={data.overdue.amount}
              currency={data.currency}
              hint={data.overdue.count ? plural(data.overdue.count, "invoice") : "Nothing overdue"}
              to="/invoices?view=overdue"
            />
            <Metric
              label="Due in the next 7 days"
              tone="soon"
              amount={data.due_this_week.amount}
              currency={data.currency}
              hint={plural(data.due_this_week.count, "invoice")}
              to="/invoices?view=due_soon"
            />
            <Metric
              label="Collected, last 30 days"
              tone="ok"
              amount={data.collected_30d.amount}
              currency={data.currency}
              hint={plural(data.collected_30d.count, "payment")}
              to="/invoices?view=paid"
            />
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_360px]">
            <Card>
              <CardHeader title="Invoiced vs collected" description="Last 6 months, by issue date and payment date" />
              <div className="p-5">
                <MonthlyChart points={data.months} currency={data.currency} />
              </div>
            </Card>
            <Card>
              <CardHeader title="Aging" description="Open balances by how late they are" />
              <Aging data={data} />
            </Card>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="Top late payers"
                action={
                  <Link to="/clients?sort=overdue" className="text-[14px] text-brand-700 hover:underline">
                    All clients
                  </Link>
                }
              />
              <LatePayers data={data} />
            </Card>
            <Card>
              <CardHeader
                title="Coming due"
                action={
                  <Link to="/invoices?view=open" className="text-[14px] text-brand-700 hover:underline">
                    View all
                  </Link>
                }
              />
              <Upcoming data={data} />
            </Card>
          </div>

          <Card className="mt-6">
            <CardHeader
              title="Recent reminders"
              description={
                data.last_run
                  ? `Last check ${formatDateTime(data.last_run.started_at)}: ${plural(data.last_run.sent, "email")} sent`
                  : "The daily check has not run yet"
              }
              action={
                <Link to="/activity" className="text-[14px] text-brand-700 hover:underline">
                  Email activity
                </Link>
              }
            />
            <RecentEmails data={data} />
          </Card>
        </>
      )}
    </>
  );
}
