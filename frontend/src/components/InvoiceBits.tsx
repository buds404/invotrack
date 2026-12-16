import { clsx } from "clsx";
import { ArrowDown, ArrowUp, ArrowUpDown, BellOff } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { Link } from "react-router";

import { formatDate, formatMoney, formatShortDate, relativeDay } from "../lib/format";
import { useCurrency, useInvoiceAction } from "../lib/queries";
import { invoiceStatus } from "../lib/status";
import type { Invoice } from "../lib/types";
import { useToast } from "./Toast";
import { Badge, Button, Dialog, Field, Input, Skeleton } from "./ui";

export function InvoiceStatusBadge({ invoice }: { invoice: Pick<Invoice, "status" | "due_state" | "days_overdue"> }) {
  const info = invoiceStatus(invoice);
  return <Badge tone={info.tone}>{info.label}</Badge>;
}

export function NextReminder({ invoice, today }: { invoice: Invoice; today: string }) {
  if (invoice.status !== "open") return <span className="text-ink-4">–</span>;
  if (invoice.reminders_paused)
    return (
      <span className="inline-flex items-center gap-1 text-ink-3">
        <BellOff className="size-3.5" /> Paused
      </span>
    );
  if (!invoice.next_reminder) return <span className="text-ink-4">All sent</span>;
  const when = invoice.next_reminder.date <= today ? "next check" : relativeDay(today, invoice.next_reminder.date);
  return (
    <span className="text-ink-2" title={`${invoice.next_reminder.label} · ${formatDate(invoice.next_reminder.date)}`}>
      {formatShortDate(invoice.next_reminder.date < today ? today : invoice.next_reminder.date)}
      <span className="text-ink-3"> · {when}</span>
    </span>
  );
}

export interface SortState {
  sort: string;
  order: "asc" | "desc";
}

function SortHeader({
  label,
  column,
  state,
  onSort,
  align = "left",
}: {
  label: string;
  column: string;
  state?: SortState;
  onSort?: (state: SortState) => void;
  align?: "left" | "right";
}) {
  if (!state || !onSort) return <span>{label}</span>;
  const active = state.sort === column;
  const Icon = !active ? ArrowUpDown : state.order === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() =>
        onSort({
          sort: column,
          order: active && state.order === "asc" ? "desc" : "asc",
        })
      }
      className={clsx(
        "group inline-flex items-center gap-1 uppercase tracking-[inherit] hover:text-ink",
        active && "text-ink",
        align === "right" && "flex-row-reverse",
      )}
      aria-sort={active ? (state.order === "asc" ? "ascending" : "descending") : undefined}
    >
      {label}
      <Icon className={clsx("size-3", active ? "opacity-100" : "opacity-40 group-hover:opacity-80")} />
    </button>
  );
}

export function InvoiceTable({
  invoices,
  currency,
  today,
  loading,
  sort,
  onSort,
  hideClient,
  empty,
}: {
  invoices: Invoice[] | undefined;
  currency: string;
  today: string;
  loading?: boolean;
  sort?: SortState;
  onSort?: (state: SortState) => void;
  hideClient?: boolean;
  empty?: ReactNode;
}) {
  const th = "label-caps px-5 py-3 text-left text-ink-3 whitespace-nowrap";
  return (
    <>
      {/* Phones: one compact row per invoice instead of a wide table. */}
      <ul className="divide-y divide-line sm:hidden">
        {loading && !invoices
          ? Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="px-5 py-4">
                <Skeleton className="h-10 w-full" />
              </li>
            ))
          : invoices?.map((invoice) => (
              <li key={invoice.id}>
                <Link
                  to={`/invoices/${invoice.id}`}
                  className="flex items-start justify-between gap-4 px-5 py-4 active:bg-subtle"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink">
                      {hideClient ? invoice.number : invoice.client.name}
                    </span>
                    <span className="block truncate text-[13px] text-ink-3">
                      {hideClient
                        ? invoice.description || `Issued ${formatShortDate(invoice.issue_date)}`
                        : invoice.number}
                    </span>
                    <span
                      className={clsx(
                        "mt-1 block text-[13px]",
                        invoice.status === "open" && invoice.due_state === "overdue" ? "text-bad" : "text-ink-3",
                      )}
                    >
                      {invoice.status === "paid" && invoice.paid_on
                        ? `Paid ${formatShortDate(invoice.paid_on)}`
                        : invoice.status === "open"
                          ? `Due ${formatShortDate(invoice.due_date)} · ${relativeDay(today, invoice.due_date)}`
                          : `Due ${formatShortDate(invoice.due_date)}`}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1.5">
                    <span
                      className={clsx("tabular font-semibold", invoice.status === "void" && "text-ink-4 line-through")}
                    >
                      {formatMoney(invoice.amount, currency, { cents: false })}
                    </span>
                    <InvoiceStatusBadge invoice={invoice} />
                  </span>
                </Link>
              </li>
            ))}
      </ul>
      <div className="scrollbar-thin hidden overflow-x-auto sm:block">
        <table className="w-full min-w-[760px] text-[14px]">
          <thead className="border-b border-line">
            <tr>
              <th className={clsx(th, "pl-5")}>
                <SortHeader label="Invoice" column="number" state={sort} onSort={onSort} />
              </th>
              {!hideClient && (
                <th className={th}>
                  <SortHeader label="Client" column="client" state={sort} onSort={onSort} />
                </th>
              )}
              <th className={th}>
                <SortHeader label="Due date" column="due_date" state={sort} onSort={onSort} />
              </th>
              <th className={clsx(th, "text-right")}>
                <SortHeader label="Amount" column="amount" state={sort} onSort={onSort} align="right" />
              </th>
              <th className={th}>Status</th>
              <th className={clsx(th, "pr-5")}>Next reminder</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading && !invoices
              ? Array.from({ length: 6 }, (_, i) => (
                  <tr key={i}>
                    <td className="px-5 py-3" colSpan={6}>
                      <Skeleton className="h-4 w-full" />
                    </td>
                  </tr>
                ))
              : invoices?.map((invoice) => (
                  <tr key={invoice.id} className="group relative transition-colors hover:bg-subtle">
                    <td className="py-3 pr-4 pl-5">
                      <Link to={`/invoices/${invoice.id}`} className="block min-w-0 after:absolute after:inset-0">
                        <span className="block min-w-0">
                          <span className="block font-medium text-ink">{invoice.number}</span>
                          <span className="block max-w-[280px] truncate text-[13px] text-ink-3">
                            {invoice.description || `Issued ${formatShortDate(invoice.issue_date)}`}
                          </span>
                        </span>
                      </Link>
                    </td>
                    {!hideClient && (
                      <td className="px-5 py-3">
                        <div className="max-w-[220px] truncate text-ink">{invoice.client.name}</div>
                        <div className="max-w-[220px] truncate text-[13px] text-ink-3">{invoice.client.email}</div>
                      </td>
                    )}
                    <td className="px-5 py-3 whitespace-nowrap">
                      <div className="text-ink">{formatDate(invoice.due_date)}</div>
                      {invoice.status === "paid" && invoice.paid_on ? (
                        <div className="text-[13px] text-ink-3">Paid {formatShortDate(invoice.paid_on)}</div>
                      ) : invoice.status === "open" ? (
                        <div
                          className={clsx("text-[13px]", invoice.due_state === "overdue" ? "text-bad" : "text-ink-3")}
                        >
                          {relativeDay(today, invoice.due_date)}
                        </div>
                      ) : null}
                    </td>
                    <td className="tabular px-5 py-3 text-right font-medium whitespace-nowrap">
                      <span className={clsx(invoice.status === "void" && "text-ink-4 line-through")}>
                        {formatMoney(invoice.amount, currency)}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <InvoiceStatusBadge invoice={invoice} />
                    </td>
                    <td className="py-3 pr-5 pl-4 text-[13px] whitespace-nowrap">
                      <NextReminder invoice={invoice} today={today} />
                    </td>
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      {invoices && invoices.length === 0 && empty}
    </>
  );
}

/** Asks for the payment date, then marks the invoice paid. Reminders stop right away. */
export function PayDialog({ invoice, today, onClose }: { invoice: Invoice; today: string; onClose: () => void }) {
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
