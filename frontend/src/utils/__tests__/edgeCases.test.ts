import { describe, expect, it } from "vitest";
import {
  analyzeRouteRequestSchema,
  checkpointSchema,
  routeMetricsSchema,
} from "@/features/routes/routes.schema";
import { formatMiles, formatSignedMiles } from "@/utils/formatDistance";
import {
  formatDepartureLocalShort,
  formatDurationSeconds,
  formatSignedDurationSeconds,
  formatUtcInTimeZone,
} from "@/utils/formatTime";
import { buildHeatmapGeoJson, getHeatmapPropertyKey } from "@/utils/heatmapGeoJson";
import { buildRiskMileageSegments, listHazardMileage } from "@/utils/riskMileage";
import {
  clampHourIndex,
  compareToFastestRoute,
  getRouteShortName,
  getRouteViaDescription,
  hourIndexForUtc,
} from "@/utils/routeComparison";
import { measurePolyline, pointAlongPolyline } from "@/utils/routeGeometry";
import { interpolateTruckPosition } from "@/utils/truckInterpolation";
import { makeCheckpoint, makeRoute } from "./fixtures";

const validRequest = {
  origin: { lat: 34.05, lon: -118.24, label: "Los Angeles, CA" },
  destination: { lat: 39.74, lon: -104.99, label: "Denver, CO" },
  departure_local: "2026-12-08T13:00",
  load_weight_lb: 42000,
  interval_miles: 25,
  apply_hos_breaks: false,
  demo_storm_mode: false,
};

describe("request schema edge cases", () => {
  it.each([
    ["fractional weight", { load_weight_lb: 42000.5 }],
    ["NaN weight (empty number input)", { load_weight_lb: Number.NaN }],
    ["over max weight", { load_weight_lb: 150_001 }],
    ["unsupported interval", { interval_miles: 15 }],
    ["browser UTC suffix", { departure_local: "2026-12-08T13:00Z" }],
    ["whitespace label", { origin: { lat: 1, lon: 1, label: "   " } }],
  ])("rejects %s", (_name, override) => {
    expect(analyzeRouteRequestSchema.safeParse({ ...validRequest, ...override }).success).toBe(
      false,
    );
  });

  it("accepts the inclusive weight bounds", () => {
    for (const load_weight_lb of [0, 150_000]) {
      expect(analyzeRouteRequestSchema.safeParse({ ...validRequest, load_weight_lb }).success).toBe(
        true,
      );
    }
  });
});

describe("response schema edge cases", () => {
  it("accepts an unforecasted checkpoint and rejects an unknown risk tier", () => {
    const unforecasted = makeCheckpoint({
      forecast_available: false,
      weather: null,
      risk_level: null,
      risk_label: null,
    });
    expect(checkpointSchema.safeParse(unforecasted).success).toBe(true);
    expect(checkpointSchema.safeParse({ ...unforecasted, risk_level: 6 }).success).toBe(false);
  });

  it("accepts null avg_risk when nothing is forecast", () => {
    const metrics = makeRoute().metrics;
    expect(routeMetricsSchema.safeParse({ ...metrics, avg_risk: null }).success).toBe(true);
  });
});

describe("formatting edge cases", () => {
  it("never shows a signed zero for sub-minute duration deltas", () => {
    expect(formatSignedDurationSeconds(20)).toBe("±0m");
    expect(formatSignedDurationSeconds(-20)).toBe("±0m");
    expect(formatSignedDurationSeconds(-90)).toBe("−1m");
    expect(formatSignedMiles(-0.4)).toBe("±0 mi");
  });

  it("rounds durations at hour boundaries and clamps negatives", () => {
    expect(formatDurationSeconds(3599.6)).toBe("1h 00m");
    expect(formatDurationSeconds(-5)).toBe("0m");
    expect(formatDurationSeconds(48 * 3600)).toBe("48h 00m");
    expect(formatMiles(0.4)).toBe("0 mi");
  });

  it("formats across DST and keeps the raw departure on bad input", () => {
    // 2027-03-14 10:00Z is 03:00 PDT, just after the spring-forward gap.
    expect(formatUtcInTimeZone("2027-03-14T10:00:00Z", "America/Los_Angeles")).toContain("PDT");
    expect(formatUtcInTimeZone("2027-03-14T09:00:00Z", "America/Los_Angeles")).toContain("PST");
    // Arizona never observes DST.
    expect(formatUtcInTimeZone("2027-07-01T19:00:00Z", "America/Phoenix")).toContain("MST");
    expect(formatDepartureLocalShort("not-a-date")).toBe("not-a-date");
  });
});

describe("route comparison edge cases", () => {
  it("handles empty lists, exact ties and label shapes", () => {
    expect(compareToFastestRoute([]).size).toBe(0);
    const tie = compareToFastestRoute([
      makeRoute({ id: "route-a" }),
      makeRoute({ id: "route-b", distance_miles: 120 }),
    ]);
    expect(tie.get("route-a")?.isFastest).toBe(true);
    expect(tie.get("route-b")?.deltaTravelSec).toBe(0);
    expect(tie.get("route-b")?.deltaMiles).toBe(20);
    expect(getRouteShortName("Route C (Alternative via I-80 & US-6)")).toBe("Route C");
    expect(getRouteViaDescription("Route C (Alternative via I-80 & US-6)")).toBe(
      "Alternative via I-80 & US-6",
    );
    expect(getRouteViaDescription("Route B")).toBe("");
  });

  it("returns null for unparsable instants and clamps the slider", () => {
    expect(hourIndexForUtc("garbage", "2026-12-08T16:00:00Z")).toBeNull();
    expect(hourIndexForUtc("2026-12-08T15:00:00Z", "2026-12-08T16:00:00Z")).toBe(-1);
    expect(clampHourIndex(-1)).toBe(0);
    expect(clampHourIndex(72)).toBe(48);
  });
});

describe("geometry, mileage and heatmap edge cases", () => {
  it("handles empty, single-vertex and duplicate-vertex polylines", () => {
    expect(pointAlongPolyline(measurePolyline([]), 0.5)).toBeNull();
    expect(pointAlongPolyline(measurePolyline([[1, 2]]), 0.5)).toEqual([1, 2]);
    const dup = measurePolyline([
      [1, 2],
      [1, 2],
    ]);
    expect(dup.totalKm).toBe(0);
    expect(pointAlongPolyline(dup, 1)).toEqual([1, 2]);
  });

  it("draws a zero-distance or unforecasted route without NaN segments", () => {
    const zeroMetrics = { ...makeRoute().metrics, low_miles: 0 };
    expect(buildRiskMileageSegments(zeroMetrics, 0)).toEqual([]);
    const tail = buildRiskMileageSegments({ ...zeroMetrics, low_miles: 60 }, 100);
    expect(tail.map((s) => s.key)).toEqual(["low", "uncovered"]);
    expect(tail.every((s) => Number.isFinite(s.pct))).toBe(true);
    expect(listHazardMileage({ ...zeroMetrics, severe_miles: 0.04 })).toEqual([]);
  });

  it("pads short heatmap series and floors fractional slider hours", () => {
    const geo = buildHeatmapGeoJson({
      status: "ok",
      base_utc: "2026-12-08T16:00:00Z",
      hours: 3,
      grid_step_deg: 0.4,
      points: [{ lat: 34, lon: -118, risk: [2], wind: [30], rain: [], snow: [] }],
    });
    expect(geo.features[0]?.properties).toMatchObject({ r0: 2, r2: 1, w0: 30, p1: 0 });
    expect(getHeatmapPropertyKey("wind", 47.99)).toBe("w47");
    expect(getHeatmapPropertyKey("risk", -3)).toBe("r0");
  });
});

describe("truck interpolation edge cases", () => {
  const measure = measurePolyline([
    [-118, 34],
    [-117, 35],
  ]);

  it("parks a single-checkpoint, zero-duration route at the origin then arrives", () => {
    const route = makeRoute({
      travel_time_sec: 0,
      distance_miles: 0,
      checkpoints: [makeCheckpoint()],
    });
    const atDeparture = interpolateTruckPosition({
      route,
      measure,
      baseUtcIso: "2026-12-08T16:00:00Z",
      departureUtcIso: "2026-12-08T16:00:00Z",
      hourIndex: 0,
      mapZoom: 12,
    });
    expect(atDeparture).not.toBeNull();
    expect(Number.isFinite(atDeparture?.lat ?? Number.NaN)).toBe(true);
    expect(atDeparture?.mileMarker).toBe(0);
  });
});
