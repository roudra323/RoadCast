import type { Checkpoint, WeatherMetric } from "@/features/routes/routes.schema";

/** A weather icon pinned above the checkpoint where a hazard stretch begins. */
export interface WeatherBadge {
  readonly checkpoint: Checkpoint;
  readonly metrics: readonly WeatherMetric[];
}

/** Keeps the map readable on long storm days: a few icons say "weather here" well enough. */
export const MAX_WEATHER_BADGES = 12;

/** Same hazards in the same order, so a run of identical checkpoints shows one badge. */
function sameMetrics(a: readonly WeatherMetric[], b: readonly WeatherMetric[]): boolean {
  return a.length === b.length && a.every((metric, i) => metric === b[i]);
}

/**
 * One badge where each stretch of backend-flagged weather starts: the first checkpoint of a
 * run whose trigger metrics match. Low and unforecast checkpoints carry no metrics and end a run.
 */
export function selectWeatherBadges(checkpoints: readonly Checkpoint[]): readonly WeatherBadge[] {
  const badges: WeatherBadge[] = [];
  let previous: readonly WeatherMetric[] = [];
  for (const checkpoint of checkpoints) {
    const metrics = checkpoint.trigger_metrics;
    if (metrics.length > 0 && !sameMetrics(metrics, previous)) {
      badges.push({ checkpoint, metrics });
      if (badges.length === MAX_WEATHER_BADGES) break;
    }
    previous = metrics;
  }
  return badges;
}
