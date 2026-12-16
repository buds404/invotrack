import { describe, expect, it } from "vitest";

import { invoiceStatus, lateLevel, paymentHabit } from "./status";

describe("invoiceStatus", () => {
  it("combines payment status and due state", () => {
    expect(invoiceStatus({ status: "paid", due_state: "overdue", days_overdue: 0 })).toEqual({
      label: "Paid",
      tone: "ok",
    });
    expect(invoiceStatus({ status: "open", due_state: "overdue", days_overdue: 1 }).label).toBe("1 day late");
    expect(invoiceStatus({ status: "open", due_state: "overdue", days_overdue: 12 }).tone).toBe("bad");
    expect(invoiceStatus({ status: "open", due_state: "due_today", days_overdue: 0 }).label).toBe("Due today");
    expect(invoiceStatus({ status: "void", due_state: "upcoming", days_overdue: 0 }).tone).toBe("muted");
  });

  it("gets louder the longer an invoice is late", () => {
    expect(invoiceStatus({ status: "open", due_state: "overdue", days_overdue: 42 }).tone).toBe("bad-strong");
    expect(invoiceStatus({ status: "open", due_state: "overdue", days_overdue: 63 }).tone).toBe("bad-max");
  });
});

describe("lateLevel", () => {
  it("matches the dashboard's age buckets", () => {
    expect([0, 1, 6, 7, 30, 31, 60, 61].map(lateLevel)).toEqual([0, 1, 1, 2, 2, 3, 3, 4]);
  });
});

describe("paymentHabit", () => {
  it("describes how a client usually pays", () => {
    expect(paymentHabit(null).label).toBe("No payments yet");
    expect(paymentHabit(0.4)).toEqual({ label: "On time", tone: "ok" });
    expect(paymentHabit(12.3)).toEqual({ label: "12 days late", tone: "bad" });
    expect(paymentHabit(1)).toEqual({ label: "1 day late", tone: "neutral" });
    expect(paymentHabit(7)).toEqual({ label: "7 days late", tone: "bad" });
    expect(paymentHabit(-3)).toEqual({ label: "3 days early", tone: "ok" });
  });
});
