import { describe, expect, it } from "vitest";

import { invoiceStatus, paymentHabit } from "./status";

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
