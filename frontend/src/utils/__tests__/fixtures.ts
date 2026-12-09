import type { Checkpoint, EvaluatedRoute } from "@/features/routes/routes.schema";

/** Low-risk checkpoint with sensible defaults; override only what a test cares about. */
export function makeCheckpoint(overrides: Partial<Checkpoint> = {}): Checkpoint {
  return {
    index: 0,
    mile_marker: 0,
    segment_miles: 12.5,
    lat: 34.0,
    lon: -118.0,
    elapsed_sec: 0,
    eta_utc: "2026-12-08T16:30:00Z",
    local_tz: "America/Los_Angeles",
    forecast_available: true,
    stale: false,
    weather: null,
    risk_level: 1,
    risk_label: "Low",
    trigger_reason: null,
    trigger_metrics: [],
    ...overrides,
  };
}

/** 100-mile, 1-hour route with no checkpoints unless overridden. */
export function makeRoute(overrides: Partial<EvaluatedRoute> = {}): EvaluatedRoute {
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
      coordinates: [
        [-118.0, 34.0],
        [-117.0, 35.0],
      ],
    },
    metrics: {
      no_travel_miles: 0,
      severe_miles: 0,
      high_miles: 0,
      moderate_miles: 0,
      low_miles: 100,
      avg_risk: 1,
      forecast_coverage_pct: 100,
    },
    checkpoints: [],
    ...overrides,
  };
}
