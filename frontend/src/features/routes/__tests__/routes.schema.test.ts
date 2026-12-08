import { describe, expect, it } from "vitest";
import {
  analyzeRouteRequestSchema,
  analyzeRouteResponseSchema,
} from "@/features/routes/routes.schema";

describe("analyzeRouteRequestSchema", () => {
  const validRequest = {
    origin: { lat: 34.0522, lon: -118.2437, label: "Los Angeles, CA" },
    destination: { lat: 39.7392, lon: -104.9903, label: "Denver, CO" },
    departure_local: "2026-12-08T08:00",
    load_weight_lb: 42_000,
    interval_miles: 25 as const,
    apply_hos_breaks: false,
    demo_storm_mode: false,
  };

  it("accepts a valid raw-local trip analysis payload", () => {
    const parsed = analyzeRouteRequestSchema.parse(validRequest);
    expect(parsed.load_weight_lb).toBe(42_000);
    expect(parsed.interval_miles).toBe(25);
  });

  it("rejects browser-converted UTC Z timestamps and out-of-range weights", () => {
    expect(
      analyzeRouteRequestSchema.safeParse({
        ...validRequest,
        departure_local: "2026-12-08T16:00:00Z",
      }).success,
    ).toBe(false);

    expect(
      analyzeRouteRequestSchema.safeParse({
        ...validRequest,
        load_weight_lb: 160_000,
      }).success,
    ).toBe(false);
  });
});

describe("analyzeRouteResponseSchema", () => {
  it("parses a valid backend Section 6 response payload", () => {
    const parsed = analyzeRouteResponseSchema.parse({
      meta: {
        departure_utc: "2026-12-08T16:00:00Z",
        origin_tz: "America/Los_Angeles",
        destination_tz: "America/Denver",
        routes_requested: 3,
        routes_found: 1,
        route_notice: null,
        delay_recommended: false,
        hos_applied: false,
        stale_weather_used: false,
        recommended_route_id: "route-a",
        recommendation_reason: "Only viable truck corridor returned for this trip.",
      },
      routes: [
        {
          id: "route-a",
          rank: 1,
          is_recommended: true,
          is_detour_fallback: false,
          label: "Route A (via I-15 N & I-70 E)",
          distance_miles: 1018.4,
          travel_time_sec: 56_400,
          arrival_utc: "2026-12-09T07:40:00Z",
          geometry: {
            type: "LineString",
            coordinates: [
              [-118.2437, 34.0522],
              [-104.9903, 39.7392],
            ],
          },
          metrics: {
            no_travel_miles: 0,
            severe_miles: 25,
            high_miles: 50,
            moderate_miles: 150,
            low_miles: 793.4,
            avg_risk: 1.32,
            forecast_coverage_pct: 100,
          },
          checkpoints: [],
        },
      ],
      heatmap: {
        status: "ok",
        base_utc: "2026-12-08T16:00:00Z",
        hours: 2,
        grid_step_deg: 0.4,
        points: [
          {
            lat: 37.1,
            lon: -113.6,
            risk: [1, 2],
            wind: [22.1, 25.4],
            rain: [0, 0.12],
            snow: [0, 0],
          },
        ],
      },
    });

    expect(parsed.meta.recommended_route_id).toBe("route-a");
    expect(parsed.routes[0]?.metrics.severe_miles).toBe(25);
  });
});
