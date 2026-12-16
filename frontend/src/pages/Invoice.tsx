import { clsx } from "clsx";
import {
  ArrowLeft,
  BellOff,
  BellRing,
  Check,
  CircleDashed,
  CircleSlash,
  Clock,
  Mail,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { EmailDialog } from "../components/EmailDialog";
import { EmailProblem } from "../components/EmailProblem";
import { InvoiceStatusBadge, PayDialog } from "../components/InvoiceBits";
import { InvoiceForm } from "../components/InvoiceForm";
import { useToast } from "../components/Toast";
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, Skeleton } from "../components/ui";
import { formatDate, formatDateTime, formatMoney, formatShortDate, plural, relativeDay } from "../lib/format";
import {
  useCurrency,
  useDeleteInvoice,
  useInvoice,
  useInvoiceAction,
  useInvoices,
  useRemindNow,
  useSaveInvoice,
  useSettings,
} from "../lib/queries";
import { STEP_SHORT } from "../lib/status";
import type { InvoiceDetail, ScheduleStep } from "../lib/types";

const STEP_STYLE: Record<ScheduleStep["state"], { icon: typeof Check; ring: string; text: string }> = {
  sent: { icon: Check, ring: "bg-ok text-white", text: "Sent" },
  failed: { icon: X, ring: "bg-bad text-white", text: "Failed" },
  sending: { icon: Clock, ring: "bg-brand-600 text-white", text: "Sending" },
  due: { icon: BellRing, ring: "bg-accent text-rail", text: "Next check" },
  upcoming: {
    icon: CircleDashed,
    ring: "bg-surface text-ink-4 border border-line-strong",
    text: "Scheduled",
  },
  skipped: { icon: CircleSlash, ring: "bg-fill text-ink-4", text: "Not sent" },
};

function Schedule({ invoice, today }: { invoice: InvoiceDetail; today: string }) {
  return (
    <ol className="relative px-5 py-4">
      {invoice.schedule.map((step, index) => {
        const style = STEP_STYLE[step.state];
        const Icon = style.icon;
        const last = index === invoice.schedule.length - 1;
        return (
          <li key={step.kind} className="relative flex gap-3.5 pb-5 last:pb-0">
            {!last && <span className="absolute top-7 bottom-0 left-[13px] w-px bg-line" aria-hidden />}
            <span
              className={clsx(
                "relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full",
                style.ring,
              )}
            >
              <Icon className="size-3.5" strokeWidth={2.25} />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className={clsx("font-medium", step.state === "skipped" && "text-ink-3")}>{step.label}</span>
                <span className="text-[13px] text-ink-4">{step.tone}</span>
                {!step.enabled && <Badge tone="muted">Turned off</Badge>}
              </div>
              <div className="mt-0.5 text-[13px] text-ink-3">
                {formatDate(step.date)}
                {step.state === "sent" && step.sent_at && <> · sent {formatDateTime(step.sent_at)}</>}
                {step.state === "failed" && <> · will retry at the next check</>}
                {step.state === "due" && <> · goes out at the next check</>}
                {step.state === "upcoming" &&
                  step.enabled &&
                  invoice.status === "open" &&
                  !invoice.reminders_paused && <> · {relativeDay(today, step.date)}</>}
              </div>
            </div>
            <span className={clsx("pt-1 text-[13px]", step.state === "failed" ? "text-bad" : "text-ink-4")}>
              {style.text}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Fact({ label, value, tone }: { label: string; value: string; tone?: "bad" }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-5">
      <div className="text-[13px] text-ink-3">{label}</div>
      <div className={clsx("tabular mt-1 text-[17px] font-semibold tracking-[-0.01em]", tone === "bad" && "text-bad")}>
        {value}
      </div>
    </div>
  );
}

/** The left column of the split view: open invoices, soonest due first, with this one highlighted. */
function InvoiceList({ currentId, today, currency }: { currentId: number; today: string; currency: string }) {
  const { data } = useInvoices({
    view: "open",
    sort: "due_date",
    order: "asc",
    page_size: 100,
  });
  return (
    <aside className="hidden xl:block">
      <div className="sticky top-24 overflow-hidden rounded-xl border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <span className="text-[14px] font-semibold">Open invoices</span>
          <Link to="/invoices" className="text-[13px] font-medium text-ink-3 hover:text-ink">
            View all
          </Link>
        </div>
        <ul className="scrollbar-thin max-h-[calc(100vh-11rem)] divide-y divide-line overflow-y-auto">
          {data?.items.map((item) => {
            const active = item.id === currentId;
            const late = item.due_state === "overdue";
            return (
              <li key={item.id}>
                <Link
                  to={`/invoices/${item.id}`}
                  className={clsx(
                    "flex items-start justify-between gap-3 px-5 py-3 transition-colors",
                    active ? "bg-accent-bg shadow-[inset_3px_0_0_var(--color-accent)]" : "hover:bg-subtle",
                  )}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium">{item.client.name}</span>
                    <span className={clsx("block truncate text-[12px]", late ? "font-medium text-bad" : "text-ink-3")}>
                      {item.number} ·{" "}
                      {late ? `${plural(item.days_overdue, "day")} late` : relativeDay(today, item.due_date)}
                    </span>
                  </span>
                  <span className="tabular shrink-0 text-[14px] font-semibold">
                    {formatMoney(item.amount, currency, { cents: false })}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </aside>
  );
}

export function InvoicePage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const toast = useToast();
  const currency = useCurrency();
  const today = useSettings().data?.today ?? "";
  const { data: invoice, isLoading, error } = useInvoice(id);
  const remind = useRemindNow();
  const action = useInvoiceAction();
  const remove = useDeleteInvoice();
  const save = useSaveInvoice();
  const [dialog, setDialog] = useState<null | "edit" | "pay" | "remind" | "void" | "delete">(null);
  const [emailId, setEmailId] = useState<number | null>(null);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }
  if (!invoice) {
    return (
      <Card>
        <EmptyState
          icon={<CircleSlash className="size-5" />}
          title="Invoice not found"
          action={<Button onClick={() => navigate("/invoices")}>Back to invoices</Button>}
        >
          {error?.message ?? "It may have been deleted."}
        </EmptyState>
      </Card>
    );
  }

  const open = invoice.status === "open";
  const current =
    invoice.schedule.find((s) => s.state === "due") ?? invoice.schedule.filter((s) => s.date <= today).at(-1);
  const toggleReminders = (on: boolean) =>
    save.mutate(
      {
        id: invoice.id,
        body: {
          number: invoice.number,
          client_id: invoice.client.id,
          issue_date: invoice.issue_date,
          due_date: invoice.due_date,
          amount: invoice.amount,
          description: invoice.description ?? "",
          reminders_paused: !on,
        },
      },
      {
        onSuccess: () => toast(on ? "Reminders turned on" : "Reminders paused for this invoice"),
      },
    );

  const late = open && invoice.due_state === "overdue";
  const verb = invoice.status === "paid" ? "paid" : invoice.status === "void" ? "was billed" : "owes";
  const statusLine =
    invoice.status === "paid"
      ? `Paid on ${formatDate(invoice.paid_on)}. No more reminders.`
      : invoice.status === "void"
        ? "Void. No reminders are sent."
        : [
            invoice.due_state === "overdue"
              ? `${plural(invoice.days_overdue, "day")} late`
              : `Due ${relativeDay(today, invoice.due_date)}`,
            invoice.reminders_paused
              ? "reminders paused"
              : invoice.next_reminder
                ? `next reminder ${formatShortDate(invoice.next_reminder.date < today ? today : invoice.next_reminder.date)}`
                : "every reminder has been sent",
          ].join(" · ");
  const darkButton = "border-0! bg-white/10! text-white! hover:bg-white/20!";

  return (
    <div className="grid gap-6 xl:grid-cols-[320px_1fr] [&>*]:min-w-0">
      <InvoiceList currentId={invoice.id} today={today} currency={currency} />

      <div className="min-w-0">
        <Link
          to="/invoices"
          className="mb-4 inline-flex items-center gap-1 text-[13px] font-medium text-ink-3 hover:text-ink xl:hidden"
        >
          <ArrowLeft className="size-3.5" /> Invoices
        </Link>
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-3">
          <span className="font-medium">{invoice.number}</span>
          <InvoiceStatusBadge invoice={invoice} />
          {open && invoice.reminders_paused && (
            <Badge tone="muted">
              <BellOff className="size-3" /> Reminders paused
            </Badge>
          )}
        </div>
        <h1
          className={clsx(
            "mt-2 text-[30px] leading-9 font-semibold tracking-[-0.03em]",
            invoice.status === "void" && "text-ink-3",
          )}
        >
          <Link to={`/clients/${invoice.client.id}`} className="hover:underline">
            {invoice.client.name}
          </Link>{" "}
          {verb} <span className="tabular">{formatMoney(invoice.amount, currency, { cents: false })}</span>
        </h1>
        <p className={clsx("mt-1 text-[15px] font-medium", late ? "text-bad" : "text-ink-3")}>{statusLine}</p>

        {open && (
          <div className="mt-6 [&>div]:mb-0">
            <EmailProblem
              client={invoice.client}
              action={
                <Link to={`/clients/${invoice.client.id}`}>
                  <Button size="sm">Check the client</Button>
                </Link>
              }
            />
          </div>
        )}

        <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Fact label="Issued" value={formatDate(invoice.issue_date)} />
          <Fact
            label={invoice.paid_on ? "Paid" : "Due"}
            value={formatDate(invoice.paid_on ?? invoice.due_date)}
            tone={late ? "bad" : undefined}
          />
          <Fact label="Reminders sent" value={`${invoice.reminders_sent} of ${invoice.schedule.length}`} />
          <Fact
            label="Next reminder"
            value={
              open && !invoice.reminders_paused && invoice.next_reminder
                ? formatShortDate(invoice.next_reminder.date < today ? today : invoice.next_reminder.date)
                : "None"
            }
          />
        </div>

        <div className="mt-6 space-y-6">
          {invoice.description && (
            <Card className="p-5 text-[14px]">
              <div className="label-caps mb-1 text-ink-3">What it's for</div>
              {invoice.description}
            </Card>
          )}
          <Card>
            <CardHeader
              title="Reminder schedule"
              description={
                open
                  ? invoice.reminders_paused
                    ? "Paused. No automatic emails go out for this invoice."
                    : "Each step is sent once. Missed steps are skipped, so reminders never arrive out of order."
                  : invoice.status === "paid"
                    ? `Paid on ${formatDate(invoice.paid_on)}. No more reminders.`
                    : "Void. No reminders are sent."
              }
            />
            <Schedule invoice={invoice} today={today} />
          </Card>

          <Card>
            <CardHeader
              title="Emails"
              description={
                invoice.emails.length ? plural(invoice.emails.length, "email") + " for this invoice" : undefined
              }
            />
            {invoice.emails.length === 0 ? (
              <EmptyState icon={<Mail className="size-5" />} title="No emails yet" className="py-10">
                {open ? "Reminders appear here as they go out." : "No reminders were sent for this invoice."}
              </EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {invoice.emails.map((email) => (
                  <li key={email.id}>
                    <button
                      type="button"
                      onClick={() => setEmailId(email.id)}
                      className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-subtle"
                    >
                      <span
                        className={clsx(
                          "size-2 shrink-0 rounded-full",
                          email.status === "failed" ? "bg-bad" : "bg-accent",
                        )}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{email.subject}</span>
                        <span className="block truncate text-[13px] text-ink-3">
                          {STEP_SHORT[email.kind]}
                          {email.manual && " · sent by hand"} · to {email.to_email}
                          {email.error && <span className="text-bad"> · {email.error}</span>}
                        </span>
                      </span>
                      <span className="shrink-0 text-[13px] text-ink-3">
                        {formatDateTime(email.sent_at ?? email.created_at)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div className="flex flex-wrap gap-2">
            {open && (
              <Button
                variant="ghost"
                size="sm"
                icon={<CircleSlash className="size-3.5" />}
                onClick={() => setDialog("void")}
              >
                Void invoice
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="text-bad! hover:bg-bad-bg!"
              icon={<Trash2 className="size-3.5" />}
              onClick={() => setDialog("delete")}
            >
              Delete
            </Button>
          </div>
        </div>

        <div className="sticky bottom-5 z-20 mt-6 flex flex-wrap items-center gap-2 rounded-xl bg-rail p-3 shadow-pop">
          {open ? (
            <>
              <Button className={darkButton} icon={<Send className="size-3.5" />} onClick={() => setDialog("remind")}>
                Send reminder now
              </Button>
              <Button
                className={darkButton}
                icon={invoice.reminders_paused ? <BellRing className="size-3.5" /> : <BellOff className="size-3.5" />}
                loading={save.isPending}
                onClick={() => toggleReminders(invoice.reminders_paused)}
              >
                {invoice.reminders_paused ? "Resume reminders" : "Pause reminders"}
              </Button>
              <Button className={darkButton} icon={<Pencil className="size-3.5" />} onClick={() => setDialog("edit")}>
                Edit
              </Button>
              <Button
                className="ml-auto border-0! bg-accent! text-rail! hover:bg-[#5fd0b0]!"
                icon={<Check className="size-4" />}
                onClick={() => setDialog("pay")}
              >
                Mark as paid
              </Button>
            </>
          ) : (
            <>
              <Button className={darkButton} icon={<Pencil className="size-3.5" />} onClick={() => setDialog("edit")}>
                Edit
              </Button>
              <Button
                className="ml-auto border-0! bg-accent! text-rail! hover:bg-[#5fd0b0]!"
                icon={<RotateCcw className="size-3.5" />}
                loading={action.isPending}
                onClick={() =>
                  action.mutate(
                    { id: invoice.id, action: "reopen" },
                    { onSuccess: () => toast(`${invoice.number} reopened`) },
                  )
                }
              >
                Reopen
              </Button>
            </>
          )}
        </div>
      </div>

      {dialog === "edit" && (
        <InvoiceForm invoice={invoice} onClose={() => setDialog(null)} onSaved={() => setDialog(null)} />
      )}
      {dialog === "pay" && <PayDialog invoice={invoice} today={today} onClose={() => setDialog(null)} />}
      <ConfirmDialog
        open={dialog === "remind"}
        title="Send a reminder now?"
        description={
          <>
            Sends the{" "}
            <strong className="font-medium text-ink-2">{current ? current.label.toLowerCase() : "friendly"}</strong>{" "}
            email to {invoice.client.email} right away. The automatic schedule is not affected.
          </>
        }
        confirmLabel="Send now"
        loading={remind.isPending}
        onClose={() => setDialog(null)}
        onConfirm={() =>
          remind.mutate(
            { id: invoice.id },
            {
              onSuccess: (email) => {
                setDialog(null);
                toast(
                  email.status === "sent" ? `Reminder sent to ${email.to_email}` : `Not sent: ${email.error}`,
                  email.status === "sent" ? "ok" : "bad",
                );
              },
              onError: (e) => toast(e.message, "bad"),
            },
          )
        }
      />
      <ConfirmDialog
        open={dialog === "void"}
        title={`Void ${invoice.number}?`}
        description="Use this for invoices that were cancelled or issued by mistake. Reminders stop, and it no longer counts as owed. You can reopen it later."
        confirmLabel="Void invoice"
        loading={action.isPending}
        onClose={() => setDialog(null)}
        onConfirm={() =>
          action.mutate(
            { id: invoice.id, action: "void" },
            {
              onSuccess: () => {
                setDialog(null);
                toast(`${invoice.number} voided`);
              },
            },
          )
        }
      />
      <ConfirmDialog
        open={dialog === "delete"}
        danger
        title={`Delete ${invoice.number}?`}
        description="This permanently removes the invoice and its email history. This can't be undone. To keep the record, void it instead."
        confirmLabel="Delete permanently"
        loading={remove.isPending}
        onClose={() => setDialog(null)}
        onConfirm={() =>
          remove.mutate(invoice.id, {
            onSuccess: () => {
              toast(`${invoice.number} deleted`);
              navigate("/invoices", { replace: true });
            },
          })
        }
      />
      <EmailDialog id={emailId} onClose={() => setEmailId(null)} />
    </div>
  );
}
