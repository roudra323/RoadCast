import type { Feature, FeatureCollection, Point } from "geojson";
import type { HeatmapPayload } from "@/features/routes/routes.schema";

export type HeatmapMetric = "risk" | "wind" | "rain" | "snow";

export const HEATMAP_METRIC_PREFIX: Record<HeatmapMetric, "r" | "w" | "p" | "s"> = {
  risk: "r",
  wind: "w",
  rain: "p",
  snow: "s",
} as const;

/** Feature property holding a metric at an hour, e.g. "r12" for risk at +12h. */
export function getHeatmapPropertyKey(metric: HeatmapMetric, hourIndex: number): string {
  const clampedHour = Math.max(0, Math.floor(hourIndex));
  return `${HEATMAP_METRIC_PREFIX[metric]}${clampedHour}`;
}

/** Flatten one grid cell's hourly series into r/w/p/s properties so the slider only changes paint. */
function buildCellHourProperties(
  point: HeatmapPayload["points"][number],
  hours: number,
): Record<string, number> {
  const properties: Record<string, number> = {};
  for (let h = 0; h < hours; h += 1) {
    properties[`r${h}`] = point.risk[h] ?? 1;
    properties[`w${h}`] = point.wind[h] ?? 0;
    properties[`p${h}`] = point.rain[h] ?? 0;
    properties[`s${h}`] = point.snow[h] ?? 0;
  }
  return properties;
}

/**
 * Flatten all 49 hourly weather slices onto each point feature once per trip response
 * so 0-48h slider ticks update via MapLibre paint expressions without rebuilding GeoJSON.
 */
export function buildHeatmapGeoJson(
  heatmap: HeatmapPayload,
): FeatureCollection<Point, Record<string, number>> {
  const features: Feature<Point, Record<string, number>>[] = heatmap.points.map((point) => ({
    type: "Feature",
    geometry: {
      type: "Point",
      coordinates: [point.lon, point.lat],
    },
    properties: buildCellHourProperties(point, heatmap.hours),
  }));

  return {
    type: "FeatureCollection",
    features,
  };
}

/** Mean latitude of the corridor grid, used to convert grid degrees into on-screen pixels. */
export function getHeatmapMeanLatitude(heatmap: HeatmapPayload): number {
  if (heatmap.points.length === 0) {
    return 0;
  }
  const latSum = heatmap.points.reduce((sum, point) => sum + point.lat, 0);
  return latSum / heatmap.points.length;
}
