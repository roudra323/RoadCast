import type { Checkpoint, EvaluatedRoute, RiskLevel } from "@/features/routes/routes.schema";

/** Time/distance cost of a route relative to the fastest candidate (pure arithmetic only). */
export interface FastestRouteDelta {
  readonly isFastest: boolean;
  readonly deltaTravelSec: number;
  readonly deltaMiles: number;
}

export const HEATMAP_LAST_HOUR_INDEX = 48;

/** Whole minutes exactly as `formatDurationSeconds` shows them. */
function displayedMinutes(totalSeconds: number): number {
  return Math.floor(Math.max(0, Math.round(totalSeconds)) / 60);
}

/** Compare every route against the shortest `travel_time_sec`, keyed by route id. */
export function compareToFastestRoute(
  routes: readonly EvaluatedRoute[],
): ReadonlyMap<string, FastestRouteDelta> {
  const deltas = new Map<string, FastestRouteDelta>();
  const fastest = routes.reduce<EvaluatedRoute | null>(
    (best, route) => (best === null || route.travel_time_sec < best.travel_time_sec ? route : best),
    null,
  );
  if (!fastest) {
    return deltas;
  }
  for (const route of routes) {
    deltas.set(route.id, {
      isFastest: route.id === fastest.id,
      // Differences of the values as displayed, so "9h 20m vs 7h 40m" always reads "+1h 40m".
      deltaTravelSec:
        (displayedMinutes(route.travel_time_sec) - displayedMinutes(fastest.travel_time_sec)) * 60,
      deltaMiles: Math.round(route.distance_miles) - Math.round(fastest.distance_miles),
    });
  }
  return deltas;
}

/** First checkpoint along the route scored at exactly the given backend risk tier. */
export function findFirstCheckpointAtLevel(
  route: EvaluatedRoute,
  level: RiskLevel,
): Checkpoint | null {
  return route.checkpoints.find((cp) => cp.risk_level === level) ?? null;
}

/** Fractional hours from base_utc to a UTC instant (unclamped; null on unparsable input). */
export function hourIndexForUtc(utcIso: string, baseUtcIso: string): number | null {
  const targetMs = Date.parse(utcIso);
  const baseMs = Date.parse(baseUtcIso);
  if (Number.isNaN(targetMs) || Number.isNaN(baseMs)) {
    return null;
  }
  return (targetMs - baseMs) / 3_600_000;
}

/** Clamp an hour offset onto the 0..48 heatmap slider axis. */
export function clampHourIndex(hours: number): number {
  return Math.min(HEATMAP_LAST_HOUR_INDEX, Math.max(0, hours));
}

/** `"Route B (via I-40 & I-25)"` -> `"Route B"` for compact map tags and summaries. */
export function getRouteShortName(label: string): string {
  const parenIndex = label.indexOf(" (");
  return parenIndex > 0 ? label.slice(0, parenIndex) : label;
}

/** `"Route B (via I-40 & I-25)"` -> `"via I-40 & I-25"`; empty when the label has no suffix. */
export function getRouteViaDescription(label: string): string {
  const match = /\(([^)]*)\)\s*$/.exec(label);
  return match?.[1]?.trim() ?? "";
}
