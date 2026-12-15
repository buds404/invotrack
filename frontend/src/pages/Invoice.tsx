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
  MailX,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { EmailDialog } from "../components/EmailDialog";
import { InvoiceStatusBadge } from "../components/InvoiceBits";
import { InvoiceForm } from "../components/InvoiceForm";
import { useToast } from "../components/Toast";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  DescriptionList,
  Dialog,
  EmptyState,
  Field,
  Input,
  Skeleton,
  Switch,
} from "../components/ui";
import { formatDate, formatDateTime, formatMoney, plural, relativeDay } from "../lib/format";
import {
  useCurrency,
  useDeleteInvoice,
  useInvoice,
  useInvoiceAction,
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
  due: { icon: BellRing, ring: "bg-brand-600 text-white ring-4 ring-brand-100", text: "Next check" },
  upcoming: { icon: CircleDashed, ring: "bg-surface text-ink-4 ring-1 ring-line-strong", text: "Scheduled" },
  skipped: { icon: CircleSlash, ring: "bg-canvas text-ink-4 ring-1 ring-line", text: "Not sent" },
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
            <span className={clsx("relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full", style.ring)}>
              <Icon className="size-3.5" strokeWidth={2.25} />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className={clsx("font-medium", step.state === "skipped" && "text-ink-3")}>{step.label}</span>
                <span className="text-[12px] text-ink-4">{step.tone}</span>
                {!step.enabled && <Badge tone="muted">Turned off</Badge>}
              </div>
              <div className="mt-0.5 text-[12.5px] text-ink-3">
                {formatDate(step.date)}
                {step.state === "sent" && step.sent_at && <> · sent {formatDateTime(step.sent_at)}</>}
                {step.state === "failed" && <> · will retry at the next check</>}
                {step.state === "due" && <> · goes out at the next check</>}
                {step.state === "upcoming" && step.enabled && invoice.status === "open" && !invoice.reminders_paused && (
                  <> · {relativeDay(today, step.date)}</>
                )}
              </div>
            </div>
            <span className={clsx("pt-1 text-[12px]", step.state === "failed" ? "text-bad" : "text-ink-4")}>{style.text}</span>
          </li>
        );
      })}
    </ol>
  );
}

function PayDialog({ invoice, today, onClose }: { invoice: InvoiceDetail; today: string; onClose: () => void }) {
  const [paidOn, setPaidOn] = useState(today);
  const action = useInvoiceAction();
  const toast = useToast();
  const currency = useCurrency();
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Mark ${invoice.number} as paid`}
      description={`${formatMoney(invoice.amount, currency)} from ${invoice.client.name}. Reminders stop right away.`}
      width="max-w-md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={action.isPending}
            onClick={() =>
              action.mutate(
                { id: invoice.id, action: "pay", paid_on: paidOn },
                {
                  onSuccess: () => {
                    toast(`${invoice.number} marked as paid`);
                    onClose();
                  },
                },
              )
            }
          >
            Mark as paid
          </Button>
        </>
      }
    >
      <Field label="Payment date" htmlFor="paid-on" error={action.error?.message}>
        <Input id="paid-on" type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} />
      </Field>
    </Dialog>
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
  const current = invoice.schedule.find((s) => s.state === "due") ?? invoice.schedule.filter((s) => s.date <= today).at(-1);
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
      { onSuccess: () => toast(on ? "Reminders turned on" : "Reminders paused for this invoice") },
    );

  return (
    <>
      <Link to="/invoices" className="mb-3 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-ink">
        <ArrowLeft className="size-3.5" /> Invoices
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-[21px] leading-7 font-semibold tracking-[-0.01em]">{invoice.number}</h1>
            <InvoiceStatusBadge invoice={invoice} />
            {open && invoice.reminders_paused && (
              <Badge tone="muted">
                <BellOff className="size-3" /> Reminders paused
              </Badge>
            )}
          </div>
          <p className="mt-1 text-[14px] text-ink-3">
            <Link to={`/clients/${invoice.client.id}`} className="font-medium text-ink-2 hover:underline">
              {invoice.client.name}
            </Link>{" "}
            · {formatMoney(invoice.amount, currency)} · due {formatDate(invoice.due_date)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {open ? (
            <>
              <Button icon={<Send className="size-3.5" />} onClick={() => setDialog("remind")}>
                Send reminder
              </Button>
              <Button icon={<Pencil className="size-3.5" />} onClick={() => setDialog("edit")}>
                Edit
              </Button>
              <Button variant="primary" icon={<Check className="size-3.5" />} onClick={() => setDialog("pay")}>
                Mark as paid
              </Button>
            </>
          ) : (
            <Button
              icon={<RotateCcw className="size-3.5" />}
              loading={action.isPending}
              onClick={() =>
                action.mutate({ id: invoice.id, action: "reopen" }, { onSuccess: () => toast(`${invoice.number} reopened`) })
              }
            >
              Reopen
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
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
              action={
                open ? (
                  <label className="flex items-center gap-2 text-[13px] text-ink-2">
                    Automatic
                    <Switch label="Automatic reminders" checked={!invoice.reminders_paused} onChange={toggleReminders} />
                  </label>
                ) : undefined
              }
            />
            <Schedule invoice={invoice} today={today} />
          </Card>

          <Card>
            <CardHeader
              title="Emails"
              description={invoice.emails.length ? plural(invoice.emails.length, "email") + " for this invoice" : undefined}
            />
            {invoice.emails.length === 0 ? (
              <EmptyState icon={<Mail className="size-5" />} title="No emails yet" className="py-10">
                {open ? "Reminders appear here as they go out." : "No reminders were sent for this invoice."}
              </EmptyState>
            ) : (
              <ul className="divide-y divide-line/70">
                {invoice.emails.map((email) => (
                  <li key={email.id}>
                    <button
                      type="button"
                      onClick={() => setEmailId(email.id)}
                      className="flex w-full items-center gap-3 px-5 py-2.5 text-left hover:bg-subtle"
                    >
                      <span
                        className={clsx(
                          "flex size-7 shrink-0 items-center justify-center rounded-full",
                          email.status === "failed" ? "bg-bad-bg text-bad" : "bg-brand-50 text-brand-700",
                        )}
                      >
                        {email.status === "failed" ? <MailX className="size-3.5" /> : <Mail className="size-3.5" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{email.subject}</span>
                        <span className="block truncate text-[12px] text-ink-3">
                          {STEP_SHORT[email.kind]}
                          {email.manual && " · sent by hand"} · to {email.to_email}
                          {email.error && <span className="text-bad"> · {email.error}</span>}
                        </span>
                      </span>
                      <span className="shrink-0 text-[12px] text-ink-3">{formatDateTime(email.sent_at ?? email.created_at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <div className="px-5 pt-4 pb-1">
              <div className="text-[13px] text-ink-3">Amount</div>
              <div className={clsx("tabular text-[26px] leading-9 font-semibold tracking-[-0.02em]", invoice.status === "void" && "text-ink-4 line-through")}>
                {formatMoney(invoice.amount, currency)}
              </div>
            </div>
            <div className="px-5 py-4">
              <DescriptionList
                items={[
                  { label: "Issued", value: formatDate(invoice.issue_date) },
                  {
                    label: "Due",
                    value: (
                      <>
                        {formatDate(invoice.due_date)}
                        {open && <span className={clsx("ml-1", invoice.due_state === "overdue" ? "text-bad" : "text-ink-3")}>({relativeDay(today, invoice.due_date)})</span>}
                      </>
                    ),
                  },
                  ...(invoice.paid_on ? [{ label: "Paid", value: formatDate(invoice.paid_on) }] : []),
                  { label: "Reminders sent", value: invoice.reminders_sent },
                  { label: "Description", value: invoice.description || <span className="text-ink-4">None</span> },
                ]}
              />
            </div>
          </Card>
          <Card>
            <CardHeader title="Client" />
            <div className="px-5 py-4">
              <Link to={`/clients/${invoice.client.id}`} className="font-medium hover:underline">
                {invoice.client.name}
              </Link>
              <div className="mt-0.5 text-[13px] break-all text-ink-3">{invoice.client.email}</div>
            </div>
          </Card>
          <div className="flex flex-wrap gap-2">
            {open && (
              <Button variant="ghost" size="sm" icon={<CircleSlash className="size-3.5" />} onClick={() => setDialog("void")}>
                Void invoice
              </Button>
            )}
            <Button variant="ghost" size="sm" className="text-bad! hover:bg-bad-bg!" icon={<Trash2 className="size-3.5" />} onClick={() => setDialog("delete")}>
              Delete
            </Button>
          </div>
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
            Sends the <strong className="font-medium text-ink-2">{current ? current.label.toLowerCase() : "friendly"}</strong> email to{" "}
            {invoice.client.email} right away. The automatic schedule is not affected.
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
                toast(email.status === "sent" ? `Reminder sent to ${email.to_email}` : `Not sent: ${email.error}`, email.status === "sent" ? "ok" : "bad");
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
          action.mutate({ id: invoice.id, action: "void" }, { onSuccess: () => { setDialog(null); toast(`${invoice.number} voided`); } })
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
    </>
  );
}
