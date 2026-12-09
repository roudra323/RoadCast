import type { Checkpoint, HeatmapPayload, RiskLevel } from "@/features/routes/routes.schema";
import { hourIndexForUtc } from "@/utils/routeComparison";

/** One forecast hour's risk at a place; null where the grid has no value. */
export interface HourRisk {
  readonly hour: number;
  readonly risk: RiskLevel | null;
}

/** Strip around a checkpoint's ETA: two hours before through nine after (12 cells). */
const STRIP_HOURS_BEFORE = 2;
const STRIP_HOURS_AFTER = 9;

/** Narrows a backend grid risk value (validated 1–5 by the schema) to a RiskLevel. */
function toRiskLevel(value: number | undefined): RiskLevel | null {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5 ? value : null;
}

/** Forecast hour (nearest) at which the truck reaches a checkpoint, unclamped. */
export function checkpointEtaHour(checkpoint: Checkpoint, baseUtcIso: string): number | null {
  const hours = hourIndexForUtc(checkpoint.eta_utc, baseUtcIso);
  return hours === null ? null : Math.round(hours);
}

/** Squared distance in degrees with longitude scaled by latitude, enough to rank neighbours. */
function squaredDistanceDeg(latA: number, lonA: number, latB: number, lonB: number): number {
  const lonScale = Math.cos((((latA + latB) / 2) * Math.PI) / 180);
  const dLat = latA - latB;
  const dLon = (lonA - lonB) * lonScale;
  return dLat * dLat + dLon * dLon;
}

/** Index of the grid point closest to a location, if it lies within one grid step. */
export function findNearbyGridPointIndex(
  heatmap: HeatmapPayload,
  lat: number,
  lon: number,
): number | null {
  let bestIndex: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const [index, point] of heatmap.points.entries()) {
    const distance = squaredDistanceDeg(lat, lon, point.lat, point.lon);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }
  const maxDistance = heatmap.grid_step_deg * heatmap.grid_step_deg;
  return bestDistance <= maxDistance ? bestIndex : null;
}

/**
 * Hour-by-hour risk at one checkpoint around its ETA hour, clipped to the forecast axis. The
 * arrival hour shows the checkpoint's own tier; other hours use the nearest grid point.
 */
export function buildCheckpointRiskStrip(
  heatmap: HeatmapPayload,
  checkpoint: Checkpoint,
  etaHour: number,
): readonly HourRisk[] {
  const index = findNearbyGridPointIndex(heatmap, checkpoint.lat, checkpoint.lon);
  const point = index === null ? undefined : heatmap.points[index];
  const first = Math.max(0, etaHour - STRIP_HOURS_BEFORE);
  const last = Math.min(heatmap.hours - 1, etaHour + STRIP_HOURS_AFTER);
  const strip: HourRisk[] = [];
  for (let hour = first; hour <= last; hour += 1) {
    const gridRisk = toRiskLevel(point?.risk[hour]);
    strip.push({ hour, risk: hour === etaHour ? (checkpoint.risk_level ?? gridRisk) : gridRisk });
  }
  return strip;
}
