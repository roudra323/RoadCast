import type { Feature, FeatureCollection, Point } from "geojson";
import type { HeatmapPayload } from "@/features/routes/routes.schema";

export type HeatmapMetric = "risk" | "wind" | "rain" | "snow";

export const HEATMAP_METRIC_PREFIX: Record<HeatmapMetric, "r" | "w" | "p" | "s"> = {
  risk: "r",
  wind: "w",
  rain: "p",
  snow: "s",
} as const;

export function getHeatmapPropertyKey(metric: HeatmapMetric, hourIndex: number): string {
  const clampedHour = Math.max(0, Math.floor(hourIndex));
  return `${HEATMAP_METRIC_PREFIX[metric]}${clampedHour}`;
}

/**
 * Flatten all 49 hourly weather slices onto each point feature once per trip response
 * so 0-48h slider ticks update via MapLibre paint expressions without rebuilding GeoJSON.
 */
export function buildHeatmapGeoJson(
  heatmap: HeatmapPayload,
): FeatureCollection<Point, Record<string, number>> {
  const features: Feature<Point, Record<string, number>>[] = heatmap.points.map((point) => {
    const properties: Record<string, number> = {};
    for (let h = 0; h < heatmap.hours; h += 1) {
      properties[`r${h}`] = point.risk[h] ?? 1;
      properties[`w${h}`] = point.wind[h] ?? 0;
      properties[`p${h}`] = point.rain[h] ?? 0;
      properties[`s${h}`] = point.snow[h] ?? 0;
    }

    return {
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [point.lon, point.lat],
      },
      properties,
    };
  });

  return {
    type: "FeatureCollection",
    features,
  };
}
