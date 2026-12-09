import { describe, expect, it } from "vitest";
import { formatAvgRisk, pickAvgRiskDecimals } from "@/utils/avgRiskFormat";

describe("pickAvgRiskDecimals", () => {
  it("keeps 2 decimals when routes already read differently", () => {
    expect(pickAvgRiskDecimals([1.04, 1.06, 1.2])).toBe(2);
  });

  it("adds a third decimal when two averages round to the same 2-decimal value", () => {
    const decimals = pickAvgRiskDecimals([1.048, 1.052]);
    expect(decimals).toBe(3);
    expect(formatAvgRisk(1.048, decimals)).toBe("1.048");
    expect(formatAvgRisk(1.052, decimals)).toBe("1.052");
  });

  it("goes to 4 decimals only when 3 still collide", () => {
    expect(pickAvgRiskDecimals([1.0481, 1.0484])).toBe(4);
  });

  it("stays at 2 for averages that are truly equal or equal at ranking precision", () => {
    expect(pickAvgRiskDecimals([1, 1])).toBe(2);
    expect(pickAvgRiskDecimals([1.00001, 1.00002])).toBe(2);
    expect(formatAvgRisk(1, 2)).toBe("1.00");
  });

  it("ignores routes without forecast coverage", () => {
    expect(pickAvgRiskDecimals([1.048, null, 1.052])).toBe(3);
    expect(pickAvgRiskDecimals([null])).toBe(2);
    expect(pickAvgRiskDecimals([])).toBe(2);
  });
});
