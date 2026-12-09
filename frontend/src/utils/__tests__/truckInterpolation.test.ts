import { describe, expect, it } from "vitest";
import { measurePolyline } from "@/utils/routeGeometry";
import { interpolateTruckPosition } from "@/utils/truckInterpolation";
import { makeCheckpoint } from "./fixtures";

/** 100-mile route drawn as an L-shaped polyline, with checkpoints at mile 0 / 50 / 100. */
const route = {
  distance_miles: 100,
  travel_time_sec: 7200,
  checkpoints: [
    makeCheckpoint({ index: 0, mile_marker: 0, elapsed_sec: 0 }),
    makeCheckpoint({
      index: 1,
      mile_marker: 50,
      elapsed_sec: 3600,
      risk_level: 4,
      risk_label: "Severe",
    }),
    makeCheckpoint({ index: 2, mile_marker: 100, elapsed_sec: 7200 }),
  ],
};
// Two equal-length legs: east along the equator, then north. The midpoint is the corner.
const measure = measurePolyline([
  [0, 0],
  [1, 0],
  [1, 1],
]);
// Street zoom: the heading window is at its 1.5 km minimum, so each leg's direction shows.
const timing = {
  baseUtcIso: "2026-12-08T16:00:00Z",
  departureUtcIso: "2026-12-08T16:30:00Z",
  mapZoom: 12,
};

describe("interpolateTruckPosition", () => {
  it("syncs a half-hour departure against floored base_utc", () => {
    // Slider +1h = 17:00Z, 30 min after departure -> mile 25 -> a quarter along the polyline.
    const snapshot = interpolateTruckPosition({ route, measure, ...timing, hourIndex: 1 });
    expect(snapshot?.status).toBe("en_route");
    expect(snapshot?.elapsedSec).toBe(1800);
    expect(snapshot?.mileMarker).toBeCloseTo(25, 5);
    expect(snapshot?.lon).toBeCloseTo(0.5, 2);
    expect(snapshot?.lat).toBeCloseTo(0, 5);
    // First leg runs east.
    expect(snapshot?.headingDeg).toBeCloseTo(90, 3);
    // Exactly halfway between checkpoints 0 and 1 -> the upcoming checkpoint's forecast.
    expect(snapshot?.checkpoint.index).toBe(1);
  });

  it("follows the drawn road through a corner instead of cutting across it", () => {
    // Mile 50 is the polyline midpoint, i.e. exactly the corner vertex at (1, 0).
    const snapshot = interpolateTruckPosition({ route, measure, ...timing, hourIndex: 1.5 });
    expect(snapshot?.lon).toBeCloseTo(1, 2);
    expect(snapshot?.lat).toBeCloseTo(0, 2);
    expect(snapshot?.checkpoint.risk_label).toBe("Severe");
  });

  it("reports waiting before departure with signed seconds remaining", () => {
    const snapshot = interpolateTruckPosition({ route, measure, ...timing, hourIndex: 0 });
    expect(snapshot?.status).toBe("waiting");
    expect(snapshot?.secondsFromDeparture).toBe(-1800);
    expect(snapshot?.mileMarker).toBe(0);
  });

  it("reports arrived and parks at the destination after travel time elapses", () => {
    const snapshot = interpolateTruckPosition({ route, measure, ...timing, hourIndex: 10 });
    expect(snapshot?.status).toBe("arrived");
    expect(snapshot?.elapsedSec).toBe(7200);
    expect(snapshot?.lon).toBeCloseTo(1, 5);
    expect(snapshot?.lat).toBeCloseTo(1, 5);
    // Parked facing the way it drove in: the last leg runs north.
    expect(snapshot?.headingDeg).toBeCloseTo(0, 3);
  });

  it("returns null without checkpoints or with unparsable timestamps", () => {
    expect(
      interpolateTruckPosition({
        route: { ...route, checkpoints: [] },
        measure,
        ...timing,
        hourIndex: 1,
      }),
    ).toBeNull();
    expect(
      interpolateTruckPosition({
        route,
        measure,
        baseUtcIso: "bad",
        departureUtcIso: "bad",
        hourIndex: 1,
        mapZoom: 12,
      }),
    ).toBeNull();
  });
});
