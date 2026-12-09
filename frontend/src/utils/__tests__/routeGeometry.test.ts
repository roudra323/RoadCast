import { describe, expect, it } from "vitest";
import {
  bearingDeg,
  haversineKm,
  easeHeadingDeg,
  headingAlongPolyline,
  headingWindowKm,
  MIN_HEADING_WINDOW_KM,
  measurePolyline,
  pointAlongPolyline,
  shortestTurnDeg,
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

describe("headingWindowKm", () => {
  it("covers about 25 screen pixels of ground when zoomed out", () => {
    // Zoom 5 at the equator: 78,271.517 / 32 ≈ 2.446 km per pixel, so 25 px ≈ 61 km.
    expect(headingWindowKm(5, 0)).toBeCloseTo(61.15, 1);
    // Further north each pixel covers less ground (cos 60° = 0.5).
    expect(headingWindowKm(5, 60)).toBeCloseTo(30.57, 1);
  });

  it("never drops below the street-level minimum", () => {
    expect(headingWindowKm(14, 40)).toBe(MIN_HEADING_WINDOW_KM);
    expect(headingWindowKm(Number.NaN, 40)).toBe(MIN_HEADING_WINDOW_KM);
  });
});

describe("zoom-aware heading", () => {
  // Northbound road with a 5 km sidestep east halfway: visible up close, not when zoomed out.
  const measure = measurePolyline([
    [0, 0],
    [0, 0.5],
    [0.045, 0.52],
    [0.045, 1],
  ]);

  it("follows the sidestep at street zoom", () => {
    const heading = headingAlongPolyline(measure, 0.5, headingWindowKm(12, 0.5)) ?? 0;
    expect(heading).toBeGreaterThan(30);
  });

  it("keeps facing up the road when zoomed out", () => {
    const heading = headingAlongPolyline(measure, 0.5, headingWindowKm(5, 0.5)) ?? 0;
    expect(Math.min(heading, 360 - heading)).toBeLessThan(5);
  });
});

describe("heading easing", () => {
  it("turns the short way round across north", () => {
    expect(shortestTurnDeg(350, 10)).toBeCloseTo(20);
    expect(shortestTurnDeg(10, 350)).toBeCloseTo(-20);
    expect(shortestTurnDeg(0, 180)).toBeCloseTo(180);
  });

  it("closes about 63% of the turn per time constant", () => {
    expect(easeHeadingDeg(0, 90, 50, 50)).toBeCloseTo(90 * (1 - Math.exp(-1)), 3);
    expect(easeHeadingDeg(350, 10, 50, 50)).toBeCloseTo((350 + 20 * (1 - Math.exp(-1))) % 360, 3);
  });

  it("does not move without elapsed time and lands on the target with no time constant", () => {
    expect(easeHeadingDeg(30, 90, 0, 50)).toBeCloseTo(30);
    expect(easeHeadingDeg(30, 90, -16, 50)).toBeCloseTo(30);
    expect(easeHeadingDeg(30, 90, 16, 0)).toBeCloseTo(90);
  });
});
