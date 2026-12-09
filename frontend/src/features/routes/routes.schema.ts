import { z } from "zod";

export const MAX_LOAD_WEIGHT_LB = 150_000;
export const INTERVAL_MILES_OPTIONS = [10, 25, 50] as const;

export const intervalMilesSchema = z.union([z.literal(10), z.literal(25), z.literal(50)]);

export const locationPointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  label: z.string().trim().min(1, "Select a location from the dropdown suggestions.").max(255),
  timezone: z.string().min(1).optional(),
});

export const departureLocalSchema = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/,
    "Departure must be a local YYYY-MM-DDTHH:mm value without browser timezone offset.",
  );

export const analyzeRouteRequestSchema = z.object({
  origin: locationPointSchema,
  destination: locationPointSchema,
  departure_local: departureLocalSchema,
  load_weight_lb: z.number().int().min(0).max(MAX_LOAD_WEIGHT_LB),
  interval_miles: intervalMilesSchema,
  apply_hos_breaks: z.boolean(),
  demo_storm_mode: z.boolean(),
});

export const weatherReadingSchema = z.object({
  wind_mph: z.number(),
  wind_gusts_mph: z.number(),
  rain_in_hr: z.number(),
  snow_in_hr: z.number(),
});

export const riskLevelSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);

/** Weather metric the backend names as behind a checkpoint's risk tier. */
export const weatherMetricSchema = z.enum(["wind", "rain", "snow"]);

export const checkpointSchema = z.object({
  index: z.number().int().nonnegative(),
  mile_marker: z.number().nonnegative(),
  segment_miles: z.number().nonnegative(),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  elapsed_sec: z.number().int().nonnegative(),
  eta_utc: z.string(),
  local_tz: z.string(),
  forecast_available: z.boolean(),
  stale: z.boolean(),
  weather: weatherReadingSchema.nullable(),
  risk_level: riskLevelSchema.nullable(),
  risk_label: z.string().nullable(),
  trigger_reason: z.string().nullable(),
  // Hazards that set risk_level (several on a tie); empty when Low or unforecast.
  trigger_metrics: z.array(weatherMetricSchema),
});

export const routeMetricsSchema = z.object({
  no_travel_miles: z.number().nonnegative(),
  severe_miles: z.number().nonnegative(),
  high_miles: z.number().nonnegative(),
  moderate_miles: z.number().nonnegative(),
  low_miles: z.number().nonnegative(),
  avg_risk: z.number().nullable(),
  forecast_coverage_pct: z.number().min(0).max(100),
});

export const lineStringGeometrySchema = z.object({
  type: z.literal("LineString"),
  coordinates: z.array(z.tuple([z.number(), z.number()])),
});

export const evaluatedRouteSchema = z.object({
  id: z.string().min(1),
  rank: z.number().int().positive(),
  is_recommended: z.boolean(),
  is_detour_fallback: z.boolean(),
  label: z.string().min(1),
  distance_miles: z.number().nonnegative(),
  travel_time_sec: z.number().int().nonnegative(),
  arrival_utc: z.string(),
  geometry: lineStringGeometrySchema,
  metrics: routeMetricsSchema,
  checkpoints: z.array(checkpointSchema),
});

export const heatmapPointSchema = z.object({
  lat: z.number(),
  lon: z.number(),
  risk: z.array(z.number().int().min(1).max(5)),
  wind: z.array(z.number()),
  rain: z.array(z.number()),
  snow: z.array(z.number()),
});

export const heatmapSchema = z.object({
  status: z.enum(["ok", "temporarily_unavailable"]),
  base_utc: z.string(),
  hours: z.number().int().positive(),
  grid_step_deg: z.number().positive(),
  points: z.array(heatmapPointSchema),
});

export const routeMetaSchema = z.object({
  departure_utc: z.string(),
  origin_tz: z.string(),
  destination_tz: z.string(),
  routes_requested: z.number().int().positive(),
  routes_found: z.number().int().nonnegative(),
  route_notice: z.string().nullable(),
  delay_recommended: z.boolean(),
  hos_applied: z.boolean(),
  stale_weather_used: z.boolean(),
  recommended_route_id: z.string(),
  recommendation_reason: z.string(),
  /** Short-lived handle for POST /api/routes/briefing (expires after about 30 minutes). */
  analysis_id: z.string().nullable(),
});

export const debugTelemetrySchema = z.object({
  cache_backend: z.string(),
  route_cache_hit: z.boolean(),
  open_meteo_locations: z.number().int().nonnegative(),
  weather_cache_hits: z.number().int().nonnegative(),
  weather_cache_misses: z.number().int().nonnegative(),
  stale_cells_served: z.number().int().nonnegative(),
});

export const analyzeRouteResponseSchema = z.object({
  meta: routeMetaSchema,
  routes: z.array(evaluatedRouteSchema),
  heatmap: heatmapSchema,
  debug: debugTelemetrySchema.optional(),
});

export type IntervalMiles = z.infer<typeof intervalMilesSchema>;
export type RiskLevel = z.infer<typeof riskLevelSchema>;
export type WeatherMetric = z.infer<typeof weatherMetricSchema>;
export type LocationPoint = z.infer<typeof locationPointSchema>;
export type AnalyzeRouteRequest = z.infer<typeof analyzeRouteRequestSchema>;
export type Checkpoint = z.infer<typeof checkpointSchema>;
export type RouteMetrics = z.infer<typeof routeMetricsSchema>;
export type EvaluatedRoute = z.infer<typeof evaluatedRouteSchema>;
export type HeatmapPayload = z.infer<typeof heatmapSchema>;
export type AnalyzeRouteResponse = z.infer<typeof analyzeRouteResponseSchema>;
