import { describe, expect, it } from "vitest";

import { nextNumber } from "./InvoiceForm";

describe("nextNumber", () => {
  it("increments the trailing number and keeps padding", () => {
    expect(nextNumber("INV-2026-1065")).toBe("INV-2026-1066");
    expect(nextNumber("A-0099")).toBe("A-0100");
    expect(nextNumber("2026/007-B")).toBe("2026/008-B");
    expect(nextNumber(undefined)).toBe("INV-1001");
    expect(nextNumber("ABC")).toBe("");
  });
});
