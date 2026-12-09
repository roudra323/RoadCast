import { describe, expect, it } from "vitest";
import type { HeatmapPayload } from "@/features/routes/routes.schema";
import { buildCheckpointRiskStrip, findNearbyGridPointIndex } from "@/utils/routeRiskTimeline";
import { makeCheckpoint } from "@/utils/__tests__/fixtures";

const HOURS = 4;

/** Two grid points 0.5° apart on a 0.2° grid, with fixed per-hour risk arrays. */
function makeHeatmap(): HeatmapPayload {
  const flat = Array.from({ length: HOURS }, () => 0);
  return {
    status: "ok",
    base_utc: "2026-12-10T00:00:00Z",
    hours: HOURS,
    grid_step_deg: 0.2,
    points: [
      { lat: 40.0, lon: -105.0, risk: [1, 2, 4, 1], wind: flat, rain: flat, snow: flat },
      { lat: 40.0, lon: -104.5, risk: [3, 1, 1, 1], wind: flat, rain: flat, snow: flat },
    ],
  };
}

describe("findNearbyGridPointIndex", () => {
  it("returns the closest point within one grid step", () => {
    expect(findNearbyGridPointIndex(makeHeatmap(), 40.05, -104.55)).toBe(1);
  });

  it("returns null when every point is more than one grid step away", () => {
    expect(findNearbyGridPointIndex(makeHeatmap(), 41.0, -105.0)).toBeNull();
  });
});

describe("buildCheckpointRiskStrip", () => {
  it("covers the hours around the ETA and shows the checkpoint's own tier at arrival", () => {
    const strip = buildCheckpointRiskStrip(
      makeHeatmap(),
      makeCheckpoint({ lat: 40, lon: -105, risk_level: 3 }),
      1,
    );
    expect(strip).toEqual([
      { hour: 0, risk: 1 },
      { hour: 1, risk: 3 },
      { hour: 2, risk: 4 },
      { hour: 3, risk: 1 },
    ]);
  });
});
