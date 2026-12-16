/*
 * Today is ordered by what an owner needs first thing in the morning:
 *   1. Is anyone late, and how much? (the red Late tile, first on the left)
 *   2. What do I do about it? (the "Needs you" list, with Mark paid right there)
 *   3. What did the app already do for me? (overnight reminders)
 *   4. How is the business trending? (billed vs collected, who owes the most)
 */
import { clsx } from "clsx";
import { ArrowRight, CircleCheck, Plus, RefreshCw } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { PayDialog } from "../components/InvoiceBits";
import { useNewInvoice } from "../components/Layout";
import { MonthlyChart } from "../components/MonthlyChart";
import { useToast } from "../components/Toast";
import { Button, Card, CardHeader, EmptyState, Segmented, Skeleton } from "../components/ui";
import { addDays, formatDateTime, formatMoney, monthLabel, plural, relativeDay, timeAgo } from "../lib/format";
import { useDashboard, useInvoices, useRunNow } from "../lib/queries";
import { STEP_SHORT } from "../lib/status";
import type { Dashboard, Invoice } from "../lib/types";

type Queue = "needs" | "late" | "soon";

const LIST = { sort: "due_date", order: "asc", page_size: 50 } as const;

function money(amount: string | number, currency: string): string {
  return formatMoney(amount, currency, { cents: false });
}

/* ------------------------------------------------------------------ tiles */

function Tile({
  label,
  value,
  sub,
  to,
  tone,
  children,
}: {
  label: string;
  value: string;
  sub: ReactNode;
  to: string;
  tone?: "bad";
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className={clsx(
        "group flex flex-col rounded-xl border bg-surface p-5 transition-colors",
        tone === "bad" ? "border-bad-line hover:border-bad" : "border-line hover:border-line-strong",
      )}
    >
      <div className={clsx("label-caps", tone === "bad" ? "text-bad" : "text-ink-3")}>{label}</div>
      <div
        className={clsx(
          "tabular mt-2 text-[22px] leading-7 font-semibold tracking-[-0.03em] sm:text-[28px] sm:leading-8",
          tone === "bad" && "text-bad",
        )}
      >
        {value}
      </div>
      <div className="mt-1 text-[13px] text-ink-3">{sub}</div>
      {/* The small charts are left out on phones, so the "Needs you" list comes sooner. */}
      <div className="mt-auto hidden pt-5 sm:block">{children}</div>
    </Link>
  );
}

/** Late money split by how long it has been late. One red hue, darker = older. */
const AGE_SHADES = ["bg-bad/35", "bg-bad/60", "bg-bad/80", "bg-bad"];

function LateByAge({ data }: { data: Dashboard }) {
  const buckets = data.aging.filter((b) => b.key !== "current");
  const total = buckets.reduce((sum, b) => sum + Number(b.amount), 0);
  if (!total) return <div className="h-2 rounded-full bg-subtle" title="Nothing is late" />;
  return (
    <div>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full">
        {buckets.map((b, i) =>
          Number(b.amount) ? (
            <div
              key={b.key}
              className={AGE_SHADES[i]}
              style={{ width: `${(Number(b.amount) / total) * 100}%` }}
              title={`${b.label} late: ${money(b.amount, data.currency)} (${plural(b.count, "invoice")})`}
            />
          ) : null,
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-3">
        {buckets.map((b, i) => (
          <span key={b.key} className="inline-flex items-center gap-1">
            <span className={clsx("size-2 rounded-sm", AGE_SHADES[i])} aria-hidden />
            {b.label.replace(" days", "d").replace("Over 90d", "90d+")}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Money coming due on each of the next 7 days. */
function NextSevenDays({ today, soon, currency }: { today: string; soon: Invoice[]; currency: string }) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i);
    const amount = soon.filter((inv) => inv.due_date === date).reduce((sum, inv) => sum + Number(inv.amount), 0);
    return { date, amount };
  });
  const max = Math.max(1, ...days.map((d) => d.amount));
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "narrow", timeZone: "UTC" });
  return (
    <div>
      <div className="flex h-10 items-end gap-1.5">
        {days.map((d) => (
          <div
            key={d.date}
            className="flex-1"
            title={`${relativeDay(today, d.date)}: ${d.amount ? money(d.amount, currency) : "nothing due"}`}
          >
            <div
              className={clsx("rounded-t-[3px]", d.amount ? "bg-soon/70" : "bg-line")}
              style={{ height: `${d.amount ? Math.max(4, (d.amount / max) * 40) : 2}px` }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1.5 text-center text-[11px] text-ink-4">
        {days.map((d, i) => (
          <span key={d.date} className={clsx("flex-1", i === 0 && "font-semibold text-ink-2")}>
            {i === 0 ? "T" : weekday.format(new Date(`${d.date}T00:00:00Z`))}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Everything owed, split into not yet due and late. */
function OwedSplit({ data }: { data: Dashboard }) {
  const total = Number(data.outstanding.amount);
  const late = Number(data.overdue.amount);
  const latePct = total ? Math.round((late / total) * 100) : 0;
  return (
    <div>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-subtle">
        {total - late > 0 && <div className="bg-accent" style={{ width: `${100 - latePct}%` }} />}
        {late > 0 && <div className="bg-bad" style={{ width: `${latePct}%` }} />}
      </div>
      <div className="mt-2 flex justify-between gap-3 text-[11px] text-ink-3">
        <span className="inline-flex items-center gap-1">
          <span className="size-2 rounded-sm bg-accent" aria-hidden />
          Not yet due {100 - latePct}%
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-2 rounded-sm bg-bad" aria-hidden />
          Late {latePct}%
        </span>
      </div>
    </div>
  );
}

/** Collected per month as a small line, last point marked. */
function CollectedTrend({ data }: { data: Dashboard }) {
  const values = data.months.map((m) => Number(m.collected));
  const max = Math.max(1, ...values);
  const w = 200;
  const h = 40;
  const step = w / Math.max(1, values.length - 1);
  const points = values.map((v, i) => [i * step, h - 3 - (v / max) * (h - 6)] as const);
  const last = points[points.length - 1];
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-10 w-full overflow-visible" preserveAspectRatio="none" aria-hidden>
        <polyline
          points={points.map(([x, y]) => `${x},${y}`).join(" ")}
          fill="none"
          stroke="var(--color-series-collected)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        {last && <circle cx={last[0]} cy={last[1]} r="3.5" fill="var(--color-series-collected)" />}
      </svg>
      <div className="mt-1.5 flex justify-between text-[11px] text-ink-4">
        <span>{data.months[0] ? monthLabel(data.months[0].month) : ""}</span>
        <span className="font-semibold text-ink-2">
          {data.months.length ? monthLabel(data.months[data.months.length - 1]!.month) : ""}
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- the queue */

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
  if (!invoice.next_reminder) return `${sent} · every step is done, time to call`;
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
      <span className={clsx("w-1.5 shrink-0", late ? "bg-bad" : "bg-soon")} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-3 p-5">
        <Link to={`/invoices/${invoice.id}`} className="min-w-0 flex-1 basis-64">
          <div className={clsx("text-[15px] font-semibold tracking-[-0.01em] sm:truncate", late && "text-bad")}>
            {headline(invoice, today)}
          </div>
          <div className="mt-1 text-[13px] text-ink-3 sm:truncate">
            {invoice.number} ·{" "}
            {invoice.client.email_problem ? (
              <span className="font-medium text-bad">last email failed, check the address</span>
            ) : (
              reminderLine(invoice, today)
            )}
          </div>
        </Link>
        <div className="tabular text-[18px] font-semibold tracking-[-0.02em]">{money(invoice.amount, currency)}</div>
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
        <h2 className="text-[18px] font-semibold tracking-[-0.02em]">Needs you</h2>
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
      <ul className="space-y-3">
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
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-[180px] rounded-xl" />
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

  const day = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const late = overdue.data?.items ?? [];
  const soon = dueSoon.data?.items ?? [];
  const oldest = late.reduce((most, inv) => Math.max(most, inv.days_overdue), 0);
  const lateAmount = Number(data.overdue.amount);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-[30px] leading-9 font-semibold tracking-[-0.03em]">
          Today, {day.format(new Date(`${data.today}T00:00:00Z`))}
        </h1>
        <p className="mt-1 text-[15px] text-ink-3">
          {lateAmount ? (
            <>
              <span className="font-semibold text-bad">
                {money(lateAmount, data.currency)} is late across {plural(data.overdue.count, "invoice")}.
              </span>{" "}
              Start with the list below. Reminders handle the rest on their own.
            </>
          ) : (
            "Nothing is late. Reminders are on schedule."
          )}
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Tile
          label="Late"
          value={money(data.overdue.amount, data.currency)}
          sub={
            data.overdue.count
              ? `${plural(data.overdue.count, "invoice")}${oldest ? ` · oldest ${plural(oldest, "day")}` : ""}`
              : "Nothing is late"
          }
          to="/invoices?view=overdue"
          tone={lateAmount ? "bad" : undefined}
        >
          <LateByAge data={data} />
        </Tile>
        <Tile
          label="Due in the next 7 days"
          value={money(data.due_this_week.amount, data.currency)}
          sub={plural(data.due_this_week.count, "invoice")}
          to="/invoices?view=due_soon"
        >
          <NextSevenDays today={data.today} soon={soon} currency={data.currency} />
        </Tile>
        <Tile
          label="Owed to you in total"
          value={money(data.outstanding.amount, data.currency)}
          sub={plural(data.outstanding.count, "open invoice")}
          to="/invoices?view=open"
        >
          <OwedSplit data={data} />
        </Tile>
        <Tile
          label="Collected, last 30 days"
          value={money(data.collected_30d.amount, data.currency)}
          sub={plural(data.collected_30d.count, "invoice")}
          to="/invoices?view=paid"
        >
          <CollectedTrend data={data} />
        </Tile>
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
