import { formatSignedDurationSeconds } from "@/utils/formatTime";
import { describe, expect, it } from "vitest";
import {
  clampHourIndex,
  compareToFastestRoute,
  findFirstCheckpointAtLevel,
  getRouteShortName,
  getRouteViaDescription,
  hourIndexForUtc,
} from "@/utils/routeComparison";
import { makeCheckpoint, makeRoute } from "./fixtures";

describe("routeComparison", () => {
  it("measures every route's time and distance against the fastest one", () => {
    const deltas = compareToFastestRoute([
      makeRoute({ id: "route-b", travel_time_sec: 65_237, distance_miles: 1239.2 }),
      makeRoute({ id: "route-a", travel_time_sec: 56_340, distance_miles: 1030.9 }),
    ]);
    expect(deltas.get("route-a")).toEqual({ isFastest: true, deltaTravelSec: 0, deltaMiles: 0 });
    expect(deltas.get("route-b")?.isFastest).toBe(false);
    // 18h 07m vs 15h 39m as displayed -> exactly 2h 28m; 1,239 mi vs 1,031 mi -> 208 mi.
    expect(deltas.get("route-b")?.deltaTravelSec).toBe(8880);
    expect(deltas.get("route-b")?.deltaMiles).toBe(208);
    expect(compareToFastestRoute([]).size).toBe(0);
  });

  it("derives deltas from the displayed minutes so the cards add up", () => {
    const deltas = compareToFastestRoute([
      makeRoute({ id: "route-a", travel_time_sec: 7 * 3600 + 40 * 60 + 50 }),
      makeRoute({ id: "route-c", travel_time_sec: 9 * 3600 + 20 * 60 + 10 }),
    ]);
    // Raw difference is 1h 39m 20s, but the cards read 7h 40m and 9h 20m.
    expect(formatSignedDurationSeconds(deltas.get("route-c")?.deltaTravelSec ?? 0)).toBe("+1h 40m");
  });

  it("finds the first checkpoint at an exact backend risk tier", () => {
    const route = makeRoute({
      checkpoints: [
        makeCheckpoint({ index: 0, risk_level: 1 }),
        makeCheckpoint({ index: 1, risk_level: 4 }),
        makeCheckpoint({ index: 2, risk_level: 4 }),
      ],
    });
    expect(findFirstCheckpointAtLevel(route, 4)?.index).toBe(1);
    expect(findFirstCheckpointAtLevel(route, 5)).toBeNull();
  });

  it("converts UTC instants to fractional slider hours and clamps onto 0..48", () => {
    expect(hourIndexForUtc("2026-12-08T20:30:00Z", "2026-12-08T16:00:00Z")).toBe(4.5);
    expect(hourIndexForUtc("2026-12-11T16:00:00Z", "2026-12-08T16:00:00Z")).toBe(72);
    expect(hourIndexForUtc("garbage", "2026-12-08T16:00:00Z")).toBeNull();
    expect(clampHourIndex(72)).toBe(48);
    expect(clampHourIndex(-3)).toBe(0);
  });

  it("splits backend route labels into a short name and via description", () => {
    expect(getRouteShortName("Route B (via I-40 & I-25)")).toBe("Route B");
    expect(getRouteViaDescription("Route B (via I-40 & I-25)")).toBe("via I-40 & I-25");
    expect(getRouteShortName("Route C")).toBe("Route C");
    expect(getRouteViaDescription("Route C")).toBe("");
  });
});
