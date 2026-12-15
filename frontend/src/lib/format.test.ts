import { describe, expect, it } from "vitest";

import { addDays, daysBetween, formatDate, formatMoney, plural, relativeDay } from "./format";

describe("format", () => {
  it("formats calendar dates without shifting the day", () => {
    expect(formatDate("2026-12-31")).toBe("Dec 31, 2026");
    expect(formatDate("2026-01-01")).toBe("Jan 1, 2026");
  });

  it("formats money in the business currency", () => {
    expect(formatMoney("12500.5", "PHP")).toBe("₱12,500.50");
    expect(formatMoney("1250000", "PHP", { compact: true })).toBe("₱1.3M");
    expect(formatMoney("99", "USD", { cents: false })).toBe("$99");
  });

  it("counts days between calendar dates", () => {
    expect(daysBetween("2026-12-15", "2026-12-18")).toBe(3);
    expect(daysBetween("2026-12-15", "2026-11-15")).toBe(-30);
    expect(relativeDay("2026-12-15", "2026-12-16")).toBe("tomorrow");
    expect(relativeDay("2026-12-15", "2026-12-10")).toBe("5 days ago");
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });

  it("pluralises", () => {
    expect(plural(1, "invoice")).toBe("1 invoice");
    expect(plural(1200, "invoice")).toBe("1,200 invoices");
  });
});
