import { describe, expect, it } from "vitest";
import type { EvaluatedRoute } from "@/features/routes/routes.schema";
import {
  buildRiskColoredRouteGeoJson,
  buildTruckGeoJson,
  computeRoutesBounds,
} from "@/utils/mapLayers";

function makeRoute(coords: readonly [number, number][]): EvaluatedRoute {
  return {
    id: "route-a",
    rank: 1,
    is_recommended: true,
    is_detour_fallback: false,
    label: "Route A (via I-15)",
    distance_miles: 100,
    travel_time_sec: 3600,
    arrival_utc: "2026-12-08T17:00:00Z",
    geometry: {
      type: "LineString",
      coordinates: [...coords],
    },
    metrics: {
      no_travel_miles: 0,
      severe_miles: 10,
      high_miles: 20,
      moderate_miles: 30,
      low_miles: 40,
      avg_risk: 2.0,
      forecast_coverage_pct: 100,
    },
    checkpoints: [],
  };
}

describe("mapLayers utilities", () => {
  it("computes bounding boxes for multiple corridors and pads single-point spans", () => {
    expect(computeRoutesBounds([])).toBeNull();

    const bounds = computeRoutesBounds([
      makeRoute([
        [-118.24, 34.05],
        [-112.1, 37.6],
      ]),
      makeRoute([
        [-115.0, 35.1],
        [-104.99, 39.74],
      ]),
    ]);
    expect(bounds).toEqual([
      [-118.24, 34.05],
      [-104.99, 39.74],
    ]);

    const pointBounds = computeRoutesBounds([makeRoute([[-118.24, 34.05]])]);
    expect(pointBounds).not.toBeNull();
    if (pointBounds) {
      expect(pointBounds[1][0] - pointBounds[0][0]).toBeGreaterThan(0.01);
      expect(pointBounds[1][1] - pointBounds[0][1]).toBeGreaterThan(0.01);
    }
  });

  it("tags consecutive route segments with nearest checkpoint risk tiers", () => {
    const baseRoute = makeRoute([
      [-118.0, 34.0],
      [-116.0, 35.0],
      [-114.0, 36.0],
    ]);
    const routeWithCheckpoints: EvaluatedRoute = {
      ...baseRoute,
      checkpoints: [
        {
          index: 0,
          mile_marker: 0,
          segment_miles: 50,
          lat: 34.0,
          lon: -118.0,
          elapsed_sec: 0,
          eta_utc: "2026-12-08T16:00:00Z",
          local_tz: "America/Los_Angeles",
          forecast_available: true,
          stale: false,
          weather: null,
          risk_level: 1,
          risk_label: "Low",
          trigger_reason: null,
          trigger_metrics: [],
        },
        {
          index: 1,
          mile_marker: 100,
          segment_miles: 50,
          lat: 36.0,
          lon: -114.0,
          elapsed_sec: 3600,
          eta_utc: "2026-12-08T17:00:00Z",
          local_tz: "America/Denver",
          forecast_available: true,
          stale: false,
          weather: null,
          risk_level: 4,
          risk_label: "Severe",
          trigger_reason: "Wind 46.0 mph",
          trigger_metrics: ["wind"],
        },
      ],
    };

    const colored = buildRiskColoredRouteGeoJson(routeWithCheckpoints);
    expect(colored.features).toHaveLength(2);
    expect(colored.features[0]?.properties.riskLevel).toBe(1);
    expect(colored.features[1]?.properties.riskLevel).toBe(4);
    expect(buildRiskColoredRouteGeoJson(null).features).toHaveLength(0);
  });

  it("wraps the truck position in a one-point collection, or null when absent", () => {
    expect(buildTruckGeoJson(null)).toBeNull();
    const truck = buildTruckGeoJson({ lat: 34, lon: -118, headingDeg: 135 })?.features[0];
    expect(truck?.geometry.coordinates).toEqual([-118, 34]);
    expect(truck?.properties).toEqual({ heading_deg: 135 });
  });
});
