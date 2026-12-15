import type { DueState, Invoice, InvoiceStatus } from "./types";

export type Tone = "neutral" | "soon" | "bad" | "ok" | "brand" | "muted";

export interface StatusInfo {
  label: string;
  tone: Tone;
}

/** One label per invoice, combining its payment status and how close it is to due. */
export function invoiceStatus(invoice: Pick<Invoice, "status" | "due_state" | "days_overdue">): StatusInfo {
  const status: InvoiceStatus = invoice.status;
  if (status === "paid") return { label: "Paid", tone: "ok" };
  if (status === "void") return { label: "Void", tone: "muted" };
  const due: DueState = invoice.due_state;
  if (due === "overdue")
    return { label: `Overdue ${invoice.days_overdue} ${invoice.days_overdue === 1 ? "day" : "days"}`, tone: "bad" };
  if (due === "due_today") return { label: "Due today", tone: "soon" };
  if (due === "due_soon") return { label: "Due soon", tone: "soon" };
  return { label: "Upcoming", tone: "neutral" };
}

export const STEP_SHORT: Record<string, string> = {
  before_due: "3 days before",
  due_today: "Due date",
  overdue_7: "7 days late",
  overdue_14: "14 days late",
  overdue_30: "30 days late",
};
