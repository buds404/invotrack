import { clsx } from "clsx";
import { ArrowDown, ArrowUp, ArrowUpDown, BellOff, FileText } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { formatDate, formatMoney, formatShortDate, relativeDay } from "../lib/format";
import { invoiceStatus } from "../lib/status";
import type { Invoice } from "../lib/types";
import { Badge, Skeleton } from "./ui";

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
      <span className="text-ink-4"> · {when}</span>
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
      onClick={() => onSort({ sort: column, order: active && state.order === "asc" ? "desc" : "asc" })}
      className={clsx(
        "group inline-flex items-center gap-1 hover:text-ink",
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
  const th = "px-4 py-2.5 text-left text-[12px] font-medium text-ink-3 whitespace-nowrap";
  return (
    <div className="scrollbar-thin overflow-x-auto">
      <table className="w-full min-w-[760px] text-[13px]">
        <thead className="border-b border-line/70 bg-subtle/60">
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
        <tbody className="divide-y divide-line/70">
          {loading && !invoices
            ? Array.from({ length: 6 }, (_, i) => (
                <tr key={i}>
                  <td className="px-5 py-3.5" colSpan={6}>
                    <Skeleton className="h-4 w-full" />
                  </td>
                </tr>
              ))
            : invoices?.map((invoice) => (
                <tr key={invoice.id} className="group relative transition-colors hover:bg-subtle">
                  <td className="py-3 pr-4 pl-5">
                    <Link to={`/invoices/${invoice.id}`} className="flex items-center gap-3 after:absolute after:inset-0">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-canvas text-ink-3 ring-1 ring-line">
                        <FileText className="size-4" strokeWidth={1.75} />
                      </span>
                      <span className="min-w-0">
                        <span className="block font-mono text-[12.5px] font-medium text-ink">{invoice.number}</span>
                        <span className="block max-w-[260px] truncate text-[12px] text-ink-3">
                          {invoice.description || `Issued ${formatShortDate(invoice.issue_date)}`}
                        </span>
                      </span>
                    </Link>
                  </td>
                  {!hideClient && (
                    <td className="px-4 py-3">
                      <div className="max-w-[220px] truncate font-medium text-ink-2">{invoice.client.name}</div>
                      <div className="max-w-[220px] truncate text-[12px] text-ink-4">{invoice.client.email}</div>
                    </td>
                  )}
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="text-ink-2">{formatDate(invoice.due_date)}</div>
                    {invoice.status === "paid" && invoice.paid_on ? (
                      <div className="text-[12px] text-ink-4">Paid {formatShortDate(invoice.paid_on)}</div>
                    ) : invoice.status === "open" ? (
                      <div className={clsx("text-[12px]", invoice.due_state === "overdue" ? "text-bad" : "text-ink-4")}>
                        {relativeDay(today, invoice.due_date)}
                      </div>
                    ) : null}
                  </td>
                  <td className="tabular px-4 py-3 text-right font-medium whitespace-nowrap">
                    <span className={clsx(invoice.status === "void" && "text-ink-4 line-through")}>
                      {formatMoney(invoice.amount, currency)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <InvoiceStatusBadge invoice={invoice} />
                  </td>
                  <td className="py-3 pr-5 pl-4 text-[12.5px] whitespace-nowrap">
                    <NextReminder invoice={invoice} today={today} />
                  </td>
                </tr>
              ))}
        </tbody>
      </table>
      {invoices && invoices.length === 0 && empty}
    </div>
  );
}
