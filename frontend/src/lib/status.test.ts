import { describe, expect, it } from "vitest";

import { invoiceStatus } from "./status";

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
