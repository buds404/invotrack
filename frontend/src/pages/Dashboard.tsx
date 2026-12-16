/*
 * Today is ordered by what an owner needs first thing in the morning:
 *   1. Is anyone late, how much, and for how long? (the late card, first thing on the page)
 *   2. What do I do about it? (the "Needs you" list, with Mark paid right there)
 *   3. What did the app already do for me? (overnight reminders)
 *   4. How is the business trending? (billed vs collected, who owes the most)
 */
import { clsx } from "clsx";
import { ArrowRight, CircleCheck, Plus, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";

import { PayDialog } from "../components/InvoiceBits";
import { useNewInvoice } from "../components/Layout";
import { MonthlyChart } from "../components/MonthlyChart";
import { useToast } from "../components/Toast";
import { Button, Card, CardHeader, EmptyState, Segmented, Skeleton } from "../components/ui";
import { formatDateTime, formatMoney, plural, relativeDay, timeAgo } from "../lib/format";
import { useDashboard, useInvoices, useRunNow } from "../lib/queries";
import { lateLevel, STEP_SHORT } from "../lib/status";
import type { Dashboard, Invoice } from "../lib/types";

type Queue = "needs" | "late" | "soon";

const LIST = { sort: "due_date", order: "asc", page_size: 50 } as const;

function money(amount: string | number, currency: string): string {
  return formatMoney(amount, currency, { cents: false });
}

/* ------------------------------------------------------------ late money */

/** The four age buckets, lightest (most recent) to darkest (oldest). */
const AGE_SHADES = ["bg-age-1", "bg-age-2", "bg-age-3", "bg-age-4"];

/**
 * The first card on the page: how much is late, and for how long. One bar split by age,
 * with the amount and invoice count written under each part so nobody has to decode it.
 */
function LateMoney({ data }: { data: Dashboard }) {
  const buckets = data.aging.filter((b) => b.key !== "current");
  const lateAmount = Number(data.overdue.amount);
  const overMonth = buckets.filter((b) => b.key === "31_60" || b.key === "61_plus");
  const overMonthAmount = overMonth.reduce((sum, b) => sum + Number(b.amount), 0);

  return (
    <Card className="grid overflow-hidden lg:grid-cols-[300px_minmax(0,1fr)]">
      <Link
        to="/invoices?view=overdue"
        className="border-b border-line p-5 transition-colors hover:bg-subtle lg:border-r lg:border-b-0"
      >
        <div className="label-sm text-ink-3">Late right now</div>
        <div
          className={clsx(
            "tabular mt-1.5 text-[28px] leading-9 font-semibold tracking-[-0.03em] sm:text-[32px]",
            lateAmount ? "text-bad" : "text-ok",
          )}
        >
          {money(lateAmount, data.currency)}
        </div>
        <div className="mt-0.5 text-[13px] text-ink-3">
          {lateAmount
            ? `${plural(data.overdue.count, "invoice")} · ${plural(data.late_clients, "client")}`
            : "Nothing is late"}
        </div>
        {overMonthAmount > 0 && (
          <div className="mt-4 text-[13px] font-semibold text-bad-deep">
            {money(overMonthAmount, data.currency)} is over a month late
          </div>
        )}
      </Link>
      <div className="min-w-0 p-5">
        <div className="label-sm text-ink-3">How long it's been late</div>
        {lateAmount ? (
          <div className="mt-3 flex h-7 gap-0.5" role="img" aria-label="Late money by how long it has been late">
            {buckets.map((b, i) =>
              Number(b.amount) ? (
                <div
                  key={b.key}
                  className={clsx("min-w-2 rounded-md", AGE_SHADES[i])}
                  style={{ flexGrow: Number(b.amount), flexBasis: 0 }}
                  title={`${b.label}: ${money(b.amount, data.currency)} (${plural(b.count, "invoice")})`}
                />
              ) : null,
            )}
          </div>
        ) : (
          <div className="mt-3 h-7 rounded-md bg-ok-bg" title="Nothing is late" />
        )}
        <dl className="mt-4 grid grid-cols-2 gap-y-4 sm:grid-cols-4">
          {buckets.map((b, i) => (
            <div key={b.key} className="min-w-0 pr-4">
              <dt className="label-sm flex items-center gap-2 text-ink-3">
                <span className={clsx("size-2.5 shrink-0 rounded-[3px]", AGE_SHADES[i])} aria-hidden />
                {b.label}
              </dt>
              <dd
                className={clsx(
                  "tabular mt-1 text-[17px] font-semibold tracking-[-0.02em]",
                  b.key === "61_plus" && Number(b.amount) ? "text-bad-deep" : "text-ink",
                )}
              >
                {money(b.amount, data.currency)}
              </dd>
              <dd className="text-[13px] text-ink-3">{plural(b.count, "invoice")}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  );
}

/** Three quieter numbers in one strip under the late card. */
function Totals({ data }: { data: Dashboard }) {
  const items = [
    {
      label: "Due in the next 7 days",
      value: data.due_this_week.amount,
      sub: plural(data.due_this_week.count, "invoice"),
      to: "/invoices?view=due_soon",
    },
    {
      label: "Owed to you in total",
      value: data.outstanding.amount,
      sub: plural(data.outstanding.count, "open invoice"),
      to: "/invoices?view=open",
    },
    {
      label: "Collected, last 30 days",
      value: data.collected_30d.amount,
      sub: plural(data.collected_30d.count, "invoice"),
      to: "/invoices?view=paid",
    },
  ];
  return (
    <Card className="grid divide-y divide-line overflow-hidden sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      {items.map((item) => (
        <Link key={item.label} to={item.to} className="p-5 transition-colors hover:bg-subtle">
          <div className="label-sm text-ink-3">{item.label}</div>
          <div className="tabular mt-1.5 text-[24px] leading-8 font-semibold tracking-[-0.03em]">
            {money(item.value, data.currency)}
          </div>
          <div className="mt-0.5 text-[13px] text-ink-3">{item.sub}</div>
        </Link>
      ))}
    </Card>
  );
}

/* ------------------------------------------------------------- the queue */

/** What the reminders have done, or will do, for this invoice. */
function reminderLine(invoice: Invoice, today: string): string {
  if (invoice.reminders_paused) return "reminders paused";
  const sent = invoice.reminders_sent ? `${plural(invoice.reminders_sent, "reminder")} sent` : "no reminders sent yet";
  if (!invoice.next_reminder) return `${sent} · every step is done, time to call`;
  const when =
    invoice.next_reminder.date <= today ? "at the next check" : relativeDay(today, invoice.next_reminder.date);
  return `${sent} · ${invoice.next_reminder.label.toLowerCase()} ${when}`;
}

/** How each row looks: louder the longer it has been late. Index = lateLevel(). */
const ROW = {
  0: { row: "", label: "text-soon", name: "", amount: "" },
  1: { row: "", label: "text-bad", name: "", amount: "" },
  2: { row: "shadow-[inset_4px_0_0_var(--color-bad)]", label: "text-bad", name: "", amount: "text-bad" },
  3: {
    row: "bg-bad-bg shadow-[inset_4px_0_0_var(--color-bad)]",
    label: "text-bad-deep",
    name: "text-bad-deep",
    amount: "text-bad-deep",
  },
  4: { row: "bg-bad-deep text-white", label: "text-white", name: "text-white", amount: "text-white" },
} as const;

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
  const level = late ? lateLevel(invoice.days_overdue) : 0;
  const look = ROW[level];
  const loudest = level === 4;
  const ageLabel = late
    ? `${plural(invoice.days_overdue, "day")} late`
    : invoice.due_state === "due_today"
      ? "Due today"
      : `Due ${relativeDay(today, invoice.due_date)}`;
  return (
    <li className={clsx("flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4", look.row)}>
      <Link
        to={`/invoices/${invoice.id}`}
        className="flex min-w-0 flex-1 basis-72 flex-wrap items-center gap-x-5 gap-y-1"
      >
        <span className={clsx("tabular w-full text-[13px] font-semibold sm:w-[104px] sm:shrink-0", look.label)}>
          {ageLabel}
        </span>
        <span className="min-w-0 flex-1">
          <span className={clsx("block text-[15px] font-semibold tracking-[-0.01em] sm:truncate", look.name)}>
            {invoice.client.name}
          </span>
          <span className={clsx("mt-0.5 block text-[13px] sm:truncate", loudest ? "text-white/85" : "text-ink-3")}>
            {invoice.number} ·{" "}
            {invoice.client.email_problem ? (
              <span className={clsx("font-medium", loudest ? "text-white" : "text-bad")}>
                last email failed, check the address
              </span>
            ) : (
              reminderLine(invoice, today)
            )}
          </span>
        </span>
      </Link>
      <div className={clsx("tabular text-[17px] font-semibold tracking-[-0.02em]", look.amount)}>
        {money(invoice.amount, currency)}
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          className={loudest ? "border-white/60! bg-transparent! text-white! hover:bg-white/10!" : undefined}
          onClick={() => navigate(`/invoices/${invoice.id}`)}
        >
          View
        </Button>
        <Button
          size="sm"
          variant="primary"
          className={loudest ? "bg-white! text-bad-deep! hover:bg-bad-bg!" : undefined}
          onClick={onPay}
        >
          Mark paid
        </Button>
      </div>
    </li>
  );
}

function NeedsYou({
  data,
  late,
  soon,
  loading,
}: {
  data: Dashboard;
  late: Invoice[];
  soon: Invoice[];
  loading: boolean;
}) {
  const [queue, setQueue] = useState<Queue>("needs");
  const [paying, setPaying] = useState<Invoice | null>(null);
  const dueToday = soon.filter((invoice) => invoice.due_state === "due_today");
  const needs = [...late, ...dueToday];
  const items = queue === "needs" ? needs : queue === "late" ? late : soon;

  return (
    <section className="min-w-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[17px] font-semibold tracking-[-0.02em]">Needs you</h2>
        <Segmented
          value={queue}
          onChange={setQueue}
          options={[
            { value: "needs", label: "Late and due today", count: needs.length },
            { value: "late", label: "Late", count: late.length, tone: "bad" },
            { value: "soon", label: "Due this week", count: soon.length },
          ]}
        />
      </div>
      {loading ? (
        <Skeleton className="h-[280px] rounded-xl" />
      ) : items.length ? (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-line">
            {items.map((invoice) => (
              <QueueItem
                key={invoice.id}
                invoice={invoice}
                today={data.today}
                currency={data.currency}
                onPay={() => setPaying(invoice)}
              />
            ))}
          </ul>
        </Card>
      ) : (
        <Card>
          <EmptyState icon={<CircleCheck className="size-5" />} title="You're all caught up">
            {queue === "soon"
              ? "Nothing is due in the next 7 days."
              : "Nothing is late or due today. Reminders are on schedule."}
          </EmptyState>
        </Card>
      )}
      {paying && <PayDialog invoice={paying} today={data.today} onClose={() => setPaying(null)} />}
    </section>
  );
}

/* -------------------------------------------------------------- side cards */

function RunStat({ label, value, tone }: { label: string; value: number; tone?: "bad" }) {
  return (
    <div className="rounded-lg bg-subtle px-3 py-2.5">
      <div className={clsx("tabular text-[18px] font-semibold", tone === "bad" && value > 0 && "text-bad")}>
        {value}
      </div>
      <div className="text-[11px] text-ink-3">{label}</div>
    </div>
  );
}

function Overnight({ data }: { data: Dashboard }) {
  const run = useRunNow();
  const toast = useToast();
  const last = data.last_run;
  return (
    <Card>
      <CardHeader
        title="Reminders"
        description={data.next_run_at ? `Next check ${formatDateTime(data.next_run_at)}` : "The daily check is off"}
      />
      <div className="p-5">
        <div className="mb-3 text-[13px] text-ink-3">
          {last ? `Last check ${timeAgo(last.finished_at ?? last.started_at)}` : "No checks have run yet"}
        </div>
        {last && (
          <div className="mb-4 grid grid-cols-3 gap-2">
            <RunStat label="checked" value={last.checked} />
            <RunStat label="sent" value={last.sent} />
            <RunStat label="failed" value={last.failed} tone="bad" />
          </div>
        )}
        <Button
          className="w-full"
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
            {data.recent_emails.slice(0, 4).map((email) => (
              <li key={email.id}>
                <Link
                  to={`/invoices/${email.invoice_id}`}
                  className="flex justify-between gap-3 py-2 text-[13px] hover:text-ink"
                >
                  <span className="truncate">
                    <span className="font-medium text-ink">{email.client_name}</span>
                    <span className={email.status === "failed" ? "text-bad" : "text-ink-3"}>
                      {" "}
                      · {email.status === "failed" ? "failed" : (STEP_SHORT[email.kind] ?? "reminder").toLowerCase()}
                    </span>
                  </span>
                  <span className="shrink-0 text-ink-4">{timeAgo(email.created_at)}</span>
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
      </div>
    </Card>
  );
}

/** Clients with the most late money, as horizontal bars. */
function WhoOwesMost({ data }: { data: Dashboard }) {
  if (!data.late_payers.length) return null;
  const max = Math.max(1, ...data.late_payers.map((p) => Number(p.overdue_amount)));
  return (
    <Card>
      <CardHeader title="Who owes the most" description="Late money by client" />
      <ul className="space-y-4 p-5">
        {data.late_payers.map((p) => (
          <li key={p.client_id}>
            <Link to={`/clients/${p.client_id}`} className="block">
              <div className="flex justify-between gap-3 text-[13px]">
                <span className="truncate font-medium">{p.name}</span>
                <span className="tabular shrink-0 font-semibold">{money(p.overdue_amount, data.currency)}</span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-subtle">
                <div
                  className="h-full rounded-full bg-bad"
                  style={{ width: `${Math.max(2, (Number(p.overdue_amount) / max) * 100)}%` }}
                />
              </div>
              <div className="mt-1 text-[11px] text-ink-3">
                {plural(p.overdue_count, "invoice")} · oldest {plural(p.oldest_days, "day")} late
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ------------------------------------------------------------------- page */

export function DashboardPage() {
  const { data, isLoading } = useDashboard();
  const newInvoice = useNewInvoice();
  const overdue = useInvoices({ view: "overdue", ...LIST });
  const dueSoon = useInvoices({ view: "due_soon", ...LIST });

  if (isLoading || !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-[170px] rounded-xl" />
        <Skeleton className="h-[110px] rounded-xl" />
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

  const day = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const late = overdue.data?.items ?? [];
  const soon = dueSoon.data?.items ?? [];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[26px] leading-8 font-semibold tracking-[-0.03em]">
          {day.format(new Date(`${data.today}T00:00:00Z`))}
        </h1>
        <p className="mt-1 text-[15px] text-ink-3">
          {greeting}.{" "}
          {Number(data.overdue.amount)
            ? "Here is what needs you today. Reminders handle the rest on their own."
            : "Nothing is late. Reminders are on schedule."}
        </p>
      </header>

      <div className="space-y-4">
        <LateMoney data={data} />
        <Totals data={data} />
      </div>

      <div className="grid gap-8 xl:grid-cols-[1fr_360px] [&>*]:min-w-0">
        <NeedsYou data={data} late={late} soon={soon} loading={overdue.isLoading || dueSoon.isLoading} />
        <aside className="space-y-6">
          <Overnight data={data} />
          <WhoOwesMost data={data} />
        </aside>
      </div>

      <Card>
        <CardHeader title="Billed vs collected" description="Last 6 months" />
        <div className="p-5">
          <MonthlyChart points={data.months} currency={data.currency} width={1120} height={240} />
        </div>
      </Card>
    </div>
  );
}
