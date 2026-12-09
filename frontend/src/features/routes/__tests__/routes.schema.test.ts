import { describe, expect, it } from "vitest";
import {
  analyzeRouteRequestSchema,
  analyzeRouteResponseSchema,
} from "@/features/routes/routes.schema";

describe("routes Zod schemas", () => {
  it("accepts valid trip requests and rejects browser-timezone offsets or unsupported intervals", () => {
    const valid = {
      origin: {
        lat: 34.0522,
        lon: -118.2437,
        label: "Los Angeles, CA",
        timezone: "America/Los_Angeles",
      },
      destination: {
        lat: 39.7392,
        lon: -104.9903,
        label: "Denver, CO",
        timezone: "America/Denver",
      },
      departure_local: "2026-12-08T08:00",
      load_weight_lb: 42000,
      interval_miles: 25,
      apply_hos_breaks: false,
      demo_storm_mode: false,
    };
    expect(analyzeRouteRequestSchema.safeParse(valid).success).toBe(true);

    expect(
      analyzeRouteRequestSchema.safeParse({ ...valid, departure_local: "2026-12-08T08:00:00Z" })
        .success,
    ).toBe(false);
    expect(analyzeRouteRequestSchema.safeParse({ ...valid, load_weight_lb: 160_000 }).success).toBe(
      false,
    );
    expect(analyzeRouteRequestSchema.safeParse({ ...valid, interval_miles: 15 }).success).toBe(
      false,
    );
  });

  it("parses complete analyze responses including null-weather horizon checkpoints and debug info", () => {
    const payload = {
      meta: {
        departure_utc: "2026-12-08T16:00:00Z",
        origin_tz: "America/Los_Angeles",
        destination_tz: "America/Denver",
        routes_requested: 3,
        routes_found: 2,
        route_notice:
          "Only 2 distinct truck-legal highway corridors available between these locations.",
        delay_recommended: false,
        hos_applied: true,
        stale_weather_used: false,
        recommended_route_id: "route-a",
        recommendation_reason:
          "Fewest Severe weather miles (0 mi on Route A vs. 25 mi on Route B).",
        analysis_id: "7f3c9a2e-0b1d-4c55-9a7e-2f1e6d3c8b90",
      },
      routes: [
        {
          id: "route-a",
          rank: 1,
          is_recommended: true,
          is_detour_fallback: false,
          label: "Route A (via I-15 & I-70)",
          distance_miles: 1018.4,
          travel_time_sec: 58200,
          arrival_utc: "2026-12-09T08:10:00Z",
          geometry: {
            type: "LineString",
            coordinates: [
              [-118.2437, 34.0522],
              [-104.9903, 39.7392],
            ],
          },
          metrics: {
            no_travel_miles: 0,
            severe_miles: 0,
            high_miles: 25,
            moderate_miles: 100,
            low_miles: 843.4,
            avg_risk: 1.25,
            forecast_coverage_pct: 95.1,
          },
          checkpoints: [
            {
              index: 0,
              mile_marker: 0,
              segment_miles: 12.5,
              lat: 34.0522,
              lon: -118.2437,
              elapsed_sec: 0,
              eta_utc: "2026-12-08T16:00:00Z",
              local_tz: "America/Los_Angeles",
              forecast_available: true,
              stale: false,
              weather: {
                wind_mph: 18.2,
                wind_gusts_mph: 24.5,
                rain_in_hr: 0.0,
                snow_in_hr: 0.0,
              },
              risk_level: 1,
              risk_label: "Low",
              trigger_reason: "Clear / low-risk conditions",
              trigger_metrics: [],
            },
            {
              index: 1,
              mile_marker: 1018.4,
              segment_miles: 12.5,
              lat: 39.7392,
              lon: -104.9903,
              elapsed_sec: 58200,
              eta_utc: "2026-12-09T08:10:00Z",
              local_tz: "America/Denver",
              forecast_available: false,
              stale: false,
              weather: null,
              risk_level: null,
              risk_label: null,
              trigger_reason: null,
              trigger_metrics: [],
            },
          ],
        },
      ],
      heatmap: {
        status: "ok",
        base_utc: "2026-12-08T16:00:00Z",
        hours: 49,
        grid_step_deg: 0.4,
        points: [
          {
            lat: 37.1,
            lon: -113.6,
            risk: [1, 2],
            wind: [18.0, 27.5],
            rain: [0.0, 0.05],
            snow: [0.0, 0.0],
          },
        ],
      },
      debug: {
        cache_backend: "locmem",
        route_cache_hit: false,
        open_meteo_locations: 95,
        weather_cache_hits: 0,
        weather_cache_misses: 95,
        stale_cells_served: 0,
      },
    };

    const parsed = analyzeRouteResponseSchema.parse(payload);
    expect(parsed.routes[0]?.checkpoints[1]?.weather).toBeNull();
    expect(parsed.debug?.open_meteo_locations).toBe(95);
  });
});
