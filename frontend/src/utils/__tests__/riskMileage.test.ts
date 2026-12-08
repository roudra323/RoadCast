import { describe, expect, it } from "vitest";
import { buildRiskMileageSegments, listHazardMileage } from "@/utils/riskMileage";

const metrics = {
  no_travel_miles: 10,
  severe_miles: 20,
  high_miles: 10,
  moderate_miles: 10,
  low_miles: 30,
  avg_risk: 2.6,
  forecast_coverage_pct: 80,
};

describe("riskMileage", () => {
  it("builds proportional mileage segments including the uncovered tail", () => {
    const segments = buildRiskMileageSegments(metrics, 100);
    expect(segments.map((seg) => seg.key)).toEqual([
      "low",
      "moderate",
      "high",
      "severe",
      "noTravel",
      "uncovered",
    ]);
    const totalPct = segments.reduce((sum, seg) => sum + seg.pct, 0);
    expect(totalPct).toBeCloseTo(100, 5);
  });

  it("lists only present hazard tiers, worst first", () => {
    expect(listHazardMileage(metrics).map((h) => h.label)).toEqual(["No Travel", "Severe", "High"]);
    expect(
      listHazardMileage({ ...metrics, no_travel_miles: 0, high_miles: 0 }).map((h) => h.level),
    ).toEqual([4]);
    expect(
      listHazardMileage({ ...metrics, no_travel_miles: 0, severe_miles: 0, high_miles: 0 }),
    ).toHaveLength(0);
  });
});
