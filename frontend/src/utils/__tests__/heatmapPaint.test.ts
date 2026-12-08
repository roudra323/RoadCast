import { describe, expect, it } from "vitest";
import { RISK_COLORS, WEATHER_SCALE_COLORS } from "@/theme/theme";
import {
  buildHeatmapColorExpression,
  buildHeatmapOpacityExpression,
  buildHeatmapRadiusExpression,
  HEATMAP_LEGEND_STOPS,
  HEATMAP_MAX_OPACITY,
} from "@/utils/heatmapPaint";

describe("heatmapPaint", () => {
  it("colors risk from backend tiers and raw metrics from their own ramps", () => {
    const riskExpr = buildHeatmapColorExpression("risk", "r0");
    expect(Array.isArray(riskExpr) && riskExpr[0]).toBe("match");
    expect(riskExpr).toContain(RISK_COLORS.noTravel);

    const windExpr = buildHeatmapColorExpression("wind", "w5");
    expect(Array.isArray(windExpr) && windExpr[0]).toBe("interpolate");
    expect(windExpr).toContain(WEATHER_SCALE_COLORS.wind[4]);
    expect(windExpr).not.toContain(RISK_COLORS.low);

    expect(buildHeatmapColorExpression("rain", "p2")).toContain(WEATHER_SCALE_COLORS.rain[2]);
    expect(buildHeatmapColorExpression("snow", "s3")).toContain(WEATHER_SCALE_COLORS.snow[3]);
  });

  it("keeps Low risk and calm raw values fully transparent", () => {
    expect(buildHeatmapOpacityExpression("risk", "r0")).toEqual([
      "match",
      ["get", "r0"],
      1,
      0,
      HEATMAP_MAX_OPACITY,
    ]);
    const windOpacity = buildHeatmapOpacityExpression("wind", "w0");
    expect(windOpacity).toEqual([
      "interpolate",
      ["linear"],
      ["get", "w0"],
      0,
      0,
      25,
      HEATMAP_MAX_OPACITY,
    ]);
  });

  it("sizes blurred cells in ground distance so they double in pixels per zoom level", () => {
    const radius = buildHeatmapRadiusExpression(0.4, 37);
    expect(Array.isArray(radius)).toBe(true);
    if (!Array.isArray(radius)) return;
    const [, , , , atZ0, , atZ22] = radius;
    expect(typeof atZ0 === "number" && typeof atZ22 === "number").toBe(true);
    if (typeof atZ0 !== "number" || typeof atZ22 !== "number") return;
    expect(atZ22 / atZ0).toBeCloseTo(2 ** 22, 0);
    // 0.4 deg grid * 0.9 at 37 deg N is ~40 km; at z6 that should be roughly 40-50 px.
    expect(atZ0 * 2 ** 6).toBeGreaterThan(30);
    expect(atZ0 * 2 ** 6).toBeLessThan(60);
    const coarse = buildHeatmapRadiusExpression(0.8, 37);
    const coarseAtZ0 = Array.isArray(coarse) ? coarse[4] : null;
    expect(typeof coarseAtZ0 === "number" && coarseAtZ0 > atZ0).toBe(true);
  });

  it("publishes five legend stops per metric", () => {
    for (const stops of Object.values(HEATMAP_LEGEND_STOPS)) {
      expect(stops).toHaveLength(5);
    }
    expect(HEATMAP_LEGEND_STOPS.wind[0]?.label).toBe("Calm");
  });
});
