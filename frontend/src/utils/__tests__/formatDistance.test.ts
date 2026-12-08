import { describe, expect, it } from "vitest";
import { formatMileMarker, formatMiles, formatSignedMiles } from "@/utils/formatDistance";

describe("formatDistance", () => {
  it("rounds to whole miles with thousands separators", () => {
    expect(formatMiles(1239.16)).toBe("1,239 mi");
    expect(formatMileMarker(1000.0)).toBe("1,000");
    expect(formatMileMarker(24.6)).toBe("25");
  });

  it("signs deltas with plus, a true minus, or ±0", () => {
    expect(formatSignedMiles(329.4)).toBe("+329 mi");
    expect(formatSignedMiles(-1200)).toBe("−1,200 mi");
    expect(formatSignedMiles(0.3)).toBe("±0 mi");
  });
});
