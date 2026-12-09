import { describe, expect, it } from "vitest";
import { RISK_COLORS, RISK_LABEL_COLORS } from "@/theme/theme";
import { contrastRatio, readableTextOn, relativeLuminance } from "@/utils/colorContrast";

describe("colorContrast", () => {
  it("matches the WCAG reference values", () => {
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
    expect(relativeLuminance("#000000")).toBe(0);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(relativeLuminance("teal")).toBeNull();
  });

  it("gives every risk label white text at 4.5:1 or better", () => {
    for (const fill of Object.values(RISK_LABEL_COLORS)) {
      expect(readableTextOn(fill)).toBe("#ffffff");
      expect(contrastRatio(fill, "#ffffff") ?? 0).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("picks readable text on the bright map risk colours", () => {
    for (const fill of Object.values(RISK_COLORS)) {
      expect(contrastRatio(fill, readableTextOn(fill)) ?? 0).toBeGreaterThanOrEqual(4.5);
    }
    expect(readableTextOn(RISK_COLORS.low)).toBe("#0f172a");
    expect(readableTextOn(RISK_COLORS.noTravel)).toBe("#ffffff");
    expect(readableTextOn("primary.main")).toBe("#ffffff");
  });
});
