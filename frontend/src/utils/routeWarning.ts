import type { Checkpoint, EvaluatedRoute, RiskLevel } from "@/features/routes/routes.schema";
import { formatMileMarker, formatMiles } from "@/utils/formatDistance";
import { formatDurationSeconds } from "@/utils/formatTime";
import { findFirstCheckpointAtLevel } from "@/utils/routeComparison";
import { listHazardMileage } from "@/utils/riskMileage";

/** Within this long of departure the hazard reads as "at departure", not "in 0m". */
const AT_DEPARTURE_SEC = 10 * 60;

export interface RouteWarning {
  readonly level: RiskLevel;
  readonly label: string;
  readonly color: string;
  readonly sentence: string;
  /** First checkpoint at the worst tier; the map pins its callout here. */
  readonly checkpoint: Checkpoint | null;
}

/**
 * Plain-language warning for a route's worst hazard, built only from backend tiers, ETAs and
 * trigger reasons (no thresholds here). Null when the route has no High-or-worse miles.
 */
export function buildRouteWarning(route: EvaluatedRoute): RouteWarning | null {
  const worst = listHazardMileage(route.metrics)[0];
  if (!worst) return null;

  const checkpoint = findFirstCheckpointAtLevel(route, worst.level);
  const where = checkpoint
    ? ` ${describeWhen(checkpoint.elapsed_sec)}, near mile ${formatMileMarker(checkpoint.mile_marker)}`
    : "";
  const cause = checkpoint?.trigger_reason ? ` (${checkpoint.trigger_reason})` : "";
  const sentence =
    `${worst.label} conditions${where}${cause}. ` +
    `${formatMiles(worst.miles)} of the route at this level.`;

  return { level: worst.level, label: worst.label, color: worst.color, sentence, checkpoint };
}

/** "at departure" or "about 3h 10m after departure". */
export function describeWhen(elapsedSec: number): string {
  return elapsedSec < AT_DEPARTURE_SEC
    ? "at departure"
    : `about ${formatDurationSeconds(elapsedSec)} after departure`;
}
