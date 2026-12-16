import { describe, expect, it } from "vitest";

import { niceMax } from "./MonthlyChart";

describe("niceMax", () => {
  it("rounds up to a readable axis maximum", () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(87)).toBe(100);
    expect(niceMax(180_000)).toBe(200_000);
    expect(niceMax(230_000)).toBe(250_000);
    expect(niceMax(420_000)).toBe(500_000);
  });
});
