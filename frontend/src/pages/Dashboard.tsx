import { clsx } from "clsx";
import { ArrowRight, CircleCheck, Plus, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";

import { PayDialog } from "../components/InvoiceBits";
import { useNewInvoice } from "../components/Layout";
import { useToast } from "../components/Toast";
import { Button, Card, EmptyState, Segmented, Skeleton } from "../components/ui";
import { formatDateTime, formatMoney, monthLabel, plural, relativeDay, timeAgo } from "../lib/format";
import { useDashboard, useInvoices, useRunNow } from "../lib/queries";
import { STEP_SHORT } from "../lib/status";
import type { Dashboard, Invoice } from "../lib/types";

type Queue = "needs" | "late" | "soon";

/** One line that says why an invoice is on the list. */
function headline(invoice: Invoice, today: string): string {
  if (invoice.due_state === "overdue") return `${invoice.client.name} is ${plural(invoice.days_overdue, "day")} late`;
  if (invoice.due_state === "due_today") return `${invoice.client.name} is due today`;
  return `${invoice.client.name} is due ${relativeDay(today, invoice.due_date)}`;
}

/** What the reminders have done, or will do, for this invoice. */
function reminderLine(invoice: Invoice, today: string): string {
  if (invoice.reminders_paused) return "reminders paused";
  const sent = invoice.reminders_sent ? `${plural(invoice.reminders_sent, "reminder")} sent` : "no reminders sent yet";
  if (!invoice.next_reminder) return `${sent} · every step is done`;
  const when =
    invoice.next_reminder.date <= today ? "at the next check" : relativeDay(today, invoice.next_reminder.date);
  return `${sent} · ${invoice.next_reminder.label.toLowerCase()} ${when}`;
}

function QueueItem({
  invoice,
  today,
  currency,
  onPay,
}: {
  invoice: Invoice;
  today: string;
  currency: string;
  onPay: () => void;
}) {
  const navigate = useNavigate();
  const late = invoice.due_state === "overdue";
  return (
    <li className="flex items-stretch overflow-hidden rounded-xl border border-line bg-surface">
      <span className={clsx("w-1.5 shrink-0", late ? "bg-bad" : "bg-accent")} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-3 p-5">
        <Link to={`/invoices/${invoice.id}`} className="min-w-0 flex-1 basis-64">
          <div className="truncate text-[15px] font-semibold tracking-[-0.01em]">{headline(invoice, today)}</div>
          <div className="mt-1 truncate text-[13px] text-ink-3">
            {invoice.number} · {reminderLine(invoice, today)}
          </div>
        </Link>
        <div className="tabular text-[18px] font-semibold tracking-[-0.02em]">
          {formatMoney(invoice.amount, currency, { cents: false })}
        </div>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => navigate(`/invoices/${invoice.id}`)}>
            View
          </Button>
          <Button size="sm" variant="primary" onClick={onPay}>
            Mark paid
          </Button>
        </div>
      </div>
    </li>
  );
}

function TodayQueue({ data, title }: { data: Dashboard; title: string }) {
  const [queue, setQueue] = useState<Queue>("needs");
  const [paying, setPaying] = useState<Invoice | null>(null);
  const overdue = useInvoices({
    view: "overdue",
    sort: "due_date",
    order: "asc",
    page_size: 50,
  });
  const soon = useInvoices({
    view: "due_soon",
    sort: "due_date",
    order: "asc",
    page_size: 50,
  });

  const late = overdue.data?.items ?? [];
  const dueSoon = soon.data?.items ?? [];
  const dueToday = dueSoon.filter((invoice) => invoice.due_state === "due_today");
  const needs = [...late, ...dueToday];
  const items = queue === "needs" ? needs : queue === "late" ? late : dueSoon;
  const loading = overdue.isLoading || soon.isLoading;

  return (
    <section>
      <h1 className="text-[30px] leading-9 font-semibold tracking-[-0.03em]">{title}</h1>
      <p className="mt-1 mb-6 text-[15px] text-ink-3">
        {loading
          ? "Checking what needs you…"
          : needs.length
            ? `${plural(needs.length, "invoice")} ${needs.length === 1 ? "needs" : "need"} you. Reminders handle the rest on their own.`
            : "Nothing needs you today. Reminders are on schedule."}
      </p>
      <Segmented
        value={queue}
        onChange={setQueue}
        options={[
          { value: "needs", label: "Needs you", count: needs.length },
          { value: "late", label: "Late", count: late.length },
          { value: "soon", label: "Due this week", count: dueSoon.length },
        ]}
      />
      <ul className="mt-4 space-y-3">
        {loading ? (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[84px] rounded-xl" />)
        ) : items.length ? (
          items.map((invoice) => (
            <QueueItem
              key={invoice.id}
              invoice={invoice}
              today={data.today}
              currency={data.currency}
              onPay={() => setPaying(invoice)}
            />
          ))
        ) : (
          <li>
            <Card>
              <EmptyState icon={<CircleCheck className="size-5" />} title="You're all caught up">
                {queue === "soon"
                  ? "Nothing is due in the next 7 days."
                  : "Nothing is late or due today. Reminders are on schedule."}
              </EmptyState>
            </Card>
          </li>
        )}
      </ul>
      {paying && <PayDialog invoice={paying} today={data.today} onClose={() => setPaying(null)} />}
    </section>
  );
}

function Row({ label, value, to, tone }: { label: string; value: string; to: string; tone?: "bad" }) {
  return (
    <Link
      to={to}
      className="flex items-center justify-between gap-4 border-t border-line py-3 text-[14px] hover:text-ink"
    >
      <span className="text-ink-2">{label}</span>
      <span className={clsx("tabular font-semibold", tone === "bad" && "text-bad")}>{value}</span>
    </Link>
  );
}

/** Collected per month as small bars; the current month is marigold. */
function CollectedBars({ data }: { data: Dashboard }) {
  const max = Math.max(1, ...data.months.map((m) => Number(m.collected)));
  return (
    <div>
      <div className="flex h-24 items-end gap-2">
        {data.months.map((m, i) => {
          const value = Number(m.collected);
          const last = i === data.months.length - 1;
          return (
            <div
              key={m.month}
              className="flex-1"
              title={`${monthLabel(m.month)}: ${formatMoney(m.collected, data.currency, { cents: false })} collected`}
            >
              <div
                className={clsx("rounded-t-md", last ? "bg-accent" : "bg-line-strong")}
                style={{
                  height: `${value ? Math.max(4, (value / max) * 96) : 2}px`,
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-2 text-center text-[11px] text-ink-4">
        {data.months.map((m) => (
          <span key={m.month} className="flex-1">
            {monthLabel(m.month).slice(0, 3)}
          </span>
        ))}
      </div>
    </div>
  );
}

function SidePanel({ data }: { data: Dashboard }) {
  const run = useRunNow();
  const toast = useToast();
  return (
    <aside className="space-y-6">
      <Card className="p-5">
        <div className="label-caps text-ink-3">Owed to you</div>
        <div className="tabular mt-2 text-[36px] leading-10 font-semibold tracking-[-0.04em]">
          {formatMoney(data.outstanding.amount, data.currency, {
            cents: false,
          })}
        </div>
        <div className="mt-1 mb-4 text-[13px] text-ink-3">{plural(data.outstanding.count, "open invoice")}</div>
        <Row
          label="Late"
          value={formatMoney(data.overdue.amount, data.currency, {
            cents: false,
          })}
          to="/invoices?view=overdue"
          tone={Number(data.overdue.amount) ? "bad" : undefined}
        />
        <Row
          label="Due this week"
          value={formatMoney(data.due_this_week.amount, data.currency, {
            cents: false,
          })}
          to="/invoices?view=due_soon"
        />
        <Row
          label="Collected, last 30 days"
          value={formatMoney(data.collected_30d.amount, data.currency, {
            cents: false,
          })}
          to="/invoices?view=paid"
        />
      </Card>

      <Card className="p-5">
        <div className="label-caps mb-4 text-ink-3">Collected per month</div>
        <CollectedBars data={data} />
      </Card>

      <Card className="p-5">
        <div className="label-caps text-ink-3">Reminders</div>
        <div className="mt-2 text-[15px] font-semibold">
          {data.next_run_at ? `Next check ${formatDateTime(data.next_run_at)}` : "The daily check is off"}
        </div>
        <div className="mt-1 text-[13px] text-ink-3">
          {data.last_run
            ? `Last check ${timeAgo(data.last_run.finished_at ?? data.last_run.started_at)}: ${plural(data.last_run.sent, "email")} sent`
            : "No checks have run yet"}
        </div>
        <Button
          className="mt-4 w-full"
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
        {data.recent_emails.length > 0 && (
          <ul className="mt-4 border-t border-line pt-1">
            {data.recent_emails.slice(0, 3).map((email) => (
              <li key={email.id}>
                <Link to={`/invoices/${email.invoice_id}`} className="block py-2 text-[13px] hover:text-ink">
                  <span className="font-medium text-ink">{email.client_name}</span>
                  <span className={email.status === "failed" ? "text-bad" : "text-ink-3"}>
                    {" "}
                    · {email.status === "failed" ? "failed" : (STEP_SHORT[email.kind] ?? "reminder").toLowerCase()}
                  </span>
                </Link>
              </li>
            ))}
            <li>
              <Link
                to="/activity"
                className="inline-flex items-center gap-1 py-2 text-[13px] font-semibold text-ink-2 hover:text-ink"
              >
                All email activity <ArrowRight className="size-3.5" />
              </Link>
            </li>
          </ul>
        )}
      </Card>
    </aside>
  );
}

export function DashboardPage() {
  const { data, isLoading } = useDashboard();
  const newInvoice = useNewInvoice();

  const title = data
    ? `Today, ${new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${data.today}T00:00:00Z`))}`
    : "Today";

  if (isLoading || !data) {
    return (
      <div className="grid gap-8 xl:grid-cols-[1fr_340px]">
        <div className="space-y-3">
          <Skeleton className="h-9 w-72" />
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-[84px] rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-[420px] rounded-xl" />
      </div>
    );
  }

  if (
    data.outstanding.count === 0 &&
    data.collected_30d.count === 0 &&
    data.months.every((m) => Number(m.invoiced) === 0)
  ) {
    return (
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
    );
  }

  return (
    <div className="grid gap-8 xl:grid-cols-[1fr_340px]">
      <div className="min-w-0">
        <TodayQueue data={data} title={title} />
      </div>
      <SidePanel data={data} />
    </div>
  );
}
