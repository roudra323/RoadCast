import type { CircleLayerSpecification } from "react-map-gl/maplibre";
import { RISK_COLORS, WEATHER_SCALE_COLORS } from "@/theme/theme";
import type { HeatmapMetric } from "@/utils/heatmapGeoJson";

type CirclePaintSpec = NonNullable<CircleLayerSpecification["paint"]>;
export type CircleColorPaint = Exclude<CirclePaintSpec["circle-color"], undefined>;
export type CircleNumberPaint = Exclude<CirclePaintSpec["circle-radius"], undefined>;

export interface LegendStop {
  readonly label: string;
  readonly color: string;
}

type RawWeatherMetric = Exclude<HeatmapMetric, "risk">;

/** Peak opacity for any shaded corridor cell; low values fade toward fully transparent. */
export const HEATMAP_MAX_OPACITY = 0.5;

/** MapLibre (512px tiles) Mercator ground resolution at zoom 0 on the equator, meters/pixel. */
const METERS_PER_PIXEL_Z0 = 78_271.517;
const METERS_PER_DEGREE_LAT = 111_320;
/** Each blurred cell reaches ~0.9 grid steps so neighbors overlap into a continuous wash. */
const CELL_RADIUS_GRID_FRACTION = 0.9;

/**
 * Display-only stop values for raw-metric legends. These mirror the backend's published
 * classification boundaries for orientation only; classification itself stays in Python.
 */
const RAW_METRIC_STOPS: Record<RawWeatherMetric, readonly number[]> = {
  wind: [0, 25, 35, 45, 55],
  rain: [0, 0.1, 0.25, 0.5, 1.0],
  snow: [0, 0.5, 1.0, 2.0, 3.0],
};

const RAW_METRIC_LABELS: Record<RawWeatherMetric, readonly string[]> = {
  wind: ["Calm", "25", "35", "45", "55+ mph"],
  rain: ["Dry", "0.10", "0.25", "0.50", "1.0+ in/h"],
  snow: ["None", "0.5", "1.0", "2.0", "3.0+ in/h"],
};

/** Legend stops for a raw weather layer (wind, rain or snow). */
function buildRawLegend(metric: RawWeatherMetric): readonly LegendStop[] {
  return RAW_METRIC_LABELS[metric].map((label, i) => ({
    label,
    color: WEATHER_SCALE_COLORS[metric][i] ?? WEATHER_SCALE_COLORS[metric][0],
  }));
}

export const HEATMAP_LEGEND_STOPS: Record<HeatmapMetric, readonly LegendStop[]> = {
  risk: [
    { label: "Low", color: RISK_COLORS.low },
    { label: "Moderate", color: RISK_COLORS.moderate },
    { label: "High", color: RISK_COLORS.high },
    { label: "Severe", color: RISK_COLORS.severe },
    { label: "No Travel", color: RISK_COLORS.noTravel },
  ],
  wind: buildRawLegend("wind"),
  rain: buildRawLegend("rain"),
  snow: buildRawLegend("snow"),
};

/** Color for the active hour: backend risk tiers via `match`, raw metrics via linear ramps. */
export function buildHeatmapColorExpression(
  metric: HeatmapMetric,
  propertyKey: string,
): CircleColorPaint {
  if (metric === "risk") {
    return [
      "match",
      ["get", propertyKey],
      2,
      RISK_COLORS.moderate,
      3,
      RISK_COLORS.high,
      4,
      RISK_COLORS.severe,
      5,
      RISK_COLORS.noTravel,
      RISK_COLORS.low,
    ];
  }
  const stops = RAW_METRIC_STOPS[metric].flatMap((value, i) => [
    value,
    WEATHER_SCALE_COLORS[metric][i] ?? WEATHER_SCALE_COLORS[metric][0],
  ]);
  return ["interpolate", ["linear"], ["get", propertyKey], ...stops];
}

/**
 * Opacity for the active hour. Low-risk (tier 1) and near-zero raw values stay transparent so
 * the basemap and highway labels remain readable; hazards fade in up to `HEATMAP_MAX_OPACITY`.
 */
export function buildHeatmapOpacityExpression(
  metric: HeatmapMetric,
  propertyKey: string,
): CircleNumberPaint {
  if (metric === "risk") {
    return ["match", ["get", propertyKey], 1, 0, HEATMAP_MAX_OPACITY];
  }
  const firstShadedValue = RAW_METRIC_STOPS[metric][1] ?? 1;
  return [
    "interpolate",
    ["linear"],
    ["get", propertyKey],
    0,
    0,
    firstShadedValue,
    HEATMAP_MAX_OPACITY,
  ];
}

/**
 * Circle radius that tracks real ground distance at every zoom (exponential base 2), so the
 * blurred grid cells keep overlapping instead of separating into isolated dots when zoomed in.
 */
export function buildHeatmapRadiusExpression(
  gridStepDeg: number,
  meanLatitudeDeg: number,
): CircleNumberPaint {
  const cosLat = Math.max(0.2, Math.cos((meanLatitudeDeg * Math.PI) / 180));
  const radiusMeters = gridStepDeg * CELL_RADIUS_GRID_FRACTION * METERS_PER_DEGREE_LAT;
  const radiusPxAtZ0 = radiusMeters / (METERS_PER_PIXEL_Z0 * cosLat);
  return ["interpolate", ["exponential", 2], ["zoom"], 0, radiusPxAtZ0, 22, radiusPxAtZ0 * 2 ** 22];
}
