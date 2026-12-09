import { describe, expect, it } from "vitest";
import {
  bearingDeg,
  haversineKm,
  headingAlongPolyline,
  measurePolyline,
  pointAlongPolyline,
} from "@/utils/routeGeometry";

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

  it("gives compass bearings clockwise from north", () => {
    expect(bearingDeg([0, 0], [0, 1])).toBeCloseTo(0, 5);
    expect(bearingDeg([0, 0], [1, 0])).toBeCloseTo(90, 5);
    expect(bearingDeg([0, 0], [0, -1])).toBeCloseTo(180, 5);
    expect(bearingDeg([0, 0], [-1, 0])).toBeCloseTo(270, 5);
    expect(bearingDeg([0, 0], [1, 1])).toBeCloseTo(45, 0);
  });

  it("faces down the road around the point and keeps the end direction at either end", () => {
    // East along the equator, then north: equal legs, so the corner is the midpoint.
    const measure = measurePolyline([
      [0, 0],
      [1, 0],
      [1, 1],
    ]);
    expect(headingAlongPolyline(measure, 0.25)).toBeCloseTo(90, 3);
    expect(headingAlongPolyline(measure, 0.75)).toBeCloseTo(0, 3);
    expect(headingAlongPolyline(measure, 1)).toBeCloseTo(0, 3);
    expect(headingAlongPolyline(measure, -1)).toBeCloseTo(90, 3);
  });

  it("ignores a tiny sideways jog in the road line", () => {
    // Westbound road with a 20 m jog to the east-north-east in the middle of it.
    const measure = measurePolyline([
      [0, 0],
      [-0.5, 0],
      [-0.4998, 0.0001],
      [-1, 0.0001],
    ]);
    const heading = headingAlongPolyline(measure, 0.5) ?? 0;
    expect(Math.abs(heading - 270)).toBeLessThan(1);
  });

  it("has no heading for polylines shorter than one edge", () => {
    expect(headingAlongPolyline(measurePolyline([]), 0.5)).toBeNull();
    expect(headingAlongPolyline(measurePolyline([[5, 5]]), 0.5)).toBeNull();
    expect(
      headingAlongPolyline(
        measurePolyline([
          [5, 5],
          [5, 5],
        ]),
        0.5,
      ),
    ).toBeNull();
  });
});
