import type { DueState, Invoice, InvoiceStatus } from "./types";

export type Tone = "neutral" | "soon" | "bad" | "bad-strong" | "bad-max" | "ok" | "brand" | "muted";

export interface StatusInfo {
  label: string;
  tone: Tone;
}

/**
 * How loud "late" should look: 0 = not late, 1 = under a week, 2 = one to four weeks,
 * 3 = one to two months, 4 = over two months. Matches the dashboard's age buckets.
 */
export type LateLevel = 0 | 1 | 2 | 3 | 4;

export function lateLevel(daysLate: number): LateLevel {
  if (daysLate <= 0) return 0;
  if (daysLate < 7) return 1;
  if (daysLate <= 30) return 2;
  if (daysLate <= 60) return 3;
  return 4;
}

const LATE_TONE: Record<LateLevel, Tone> = { 0: "bad", 1: "bad", 2: "bad", 3: "bad-strong", 4: "bad-max" };

/** One label per invoice, combining its payment status and how close it is to due. */
export function invoiceStatus(invoice: Pick<Invoice, "status" | "due_state" | "days_overdue">): StatusInfo {
  const status: InvoiceStatus = invoice.status;
  if (status === "paid") return { label: "Paid", tone: "ok" };
  if (status === "void") return { label: "Void", tone: "muted" };
  const due: DueState = invoice.due_state;
  if (due === "overdue")
    return {
      label: `${invoice.days_overdue} ${invoice.days_overdue === 1 ? "day" : "days"} late`,
      tone: LATE_TONE[lateLevel(invoice.days_overdue)],
    };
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

/**
 * "12 days late", "On time", "3 days early": how a client usually pays.
 * Only a habit of a week or more late is red, so a slow payer stands out from the rest.
 */
export function paymentHabit(avgDaysLate: number | null): {
  label: string;
  tone: "bad" | "ok" | "neutral" | "muted";
} {
  if (avgDaysLate === null) return { label: "No payments yet", tone: "muted" };
  const days = Math.round(Math.abs(avgDaysLate));
  if (days === 0) return { label: "On time", tone: "ok" };
  const unit = days === 1 ? "day" : "days";
  if (avgDaysLate < 0) return { label: `${days} ${unit} early`, tone: "ok" };
  return { label: `${days} ${unit} late`, tone: days >= 7 ? "bad" : "neutral" };
}
