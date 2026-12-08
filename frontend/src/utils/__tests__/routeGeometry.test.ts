import { describe, expect, it } from "vitest";
import { haversineKm, measurePolyline, pointAlongPolyline } from "@/utils/routeGeometry";

describe("routeGeometry", () => {
  it("computes great-circle distance (1 degree of latitude ~ 111.2 km)", () => {
    expect(haversineKm([0, 0], [0, 1])).toBeCloseTo(111.19, 1);
    expect(haversineKm([-118.24, 34.05], [-118.24, 34.05])).toBe(0);
  });

  it("accumulates per-vertex distance with the first vertex at zero", () => {
    const measure = measurePolyline([
      [0, 0],
      [0, 1],
      [0, 3],
    ]);
    expect(measure.cumulativeKm[0]).toBe(0);
    expect(measure.cumulativeKm[2]).toBeCloseTo(measure.totalKm, 9);
    expect(measure.totalKm).toBeCloseTo(3 * 111.19, 0);
  });

  it("interpolates on the enclosing edge and clamps fractions outside 0..1", () => {
    const measure = measurePolyline([
      [0, 0],
      [0, 1],
      [0, 3],
    ]);
    const half = pointAlongPolyline(measure, 0.5);
    expect(half?.[0]).toBeCloseTo(0, 9);
    expect(half?.[1]).toBeCloseTo(1.5, 3);
    expect(pointAlongPolyline(measure, -2)).toEqual([0, 0]);
    expect(pointAlongPolyline(measure, 5)).toEqual([0, 3]);
    expect(pointAlongPolyline(measure, Number.NaN)).toEqual([0, 0]);
  });

  it("handles empty and single-vertex polylines without dividing by zero", () => {
    expect(pointAlongPolyline(measurePolyline([]), 0.5)).toBeNull();
    expect(pointAlongPolyline(measurePolyline([[5, 5]]), 0.5)).toEqual([5, 5]);
  });
});
