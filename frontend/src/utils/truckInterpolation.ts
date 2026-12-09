import type { Checkpoint, EvaluatedRoute } from "@/features/routes/routes.schema";
import {
  headingAlongPolyline,
  headingWindowKm,
  type PolylineMeasure,
  pointAlongPolyline,
} from "@/utils/routeGeometry";

export type TruckStatus = "waiting" | "en_route" | "arrived";

export interface TruckSnapshot {
  readonly lat: number;
  readonly lon: number;
  readonly mileMarker: number;
  /** Clamped driving-clock seconds since departure (`0..travel_time_sec`). */
  readonly elapsedSec: number;
  /** Signed seconds between the slider instant and departure (negative before departure). */
  readonly secondsFromDeparture: number;
  readonly status: TruckStatus;
  /** Compass heading of the road under the truck (0 = north), so the icon faces its travel. */
  readonly headingDeg: number;
  /** Checkpoint nearest the truck, supplying its arrival-time forecast for the callout. */
  readonly checkpoint: Checkpoint;
}

export interface TruckInterpolationInput {
  readonly route: Pick<EvaluatedRoute, "checkpoints" | "distance_miles" | "travel_time_sec">;
  readonly measure: PolylineMeasure;
  readonly baseUtcIso: string;
  readonly departureUtcIso: string;
  /** Fractional slider hours since `base_utc` (playback advances in sub-hour steps). */
  readonly hourIndex: number;
  /** Current map zoom; sets how much road the heading is measured over (see headingWindowKm). */
  readonly mapZoom: number;
}

interface MileLookup {
  readonly mileMarker: number;
  readonly checkpoint: Checkpoint;
}

/** Interpolate mile marker from the checkpoints' (elapsed_sec, mile_marker) pairs. */
function lookupMileAtElapsed(checkpoints: readonly Checkpoint[], elapsedSec: number): MileLookup {
  const first = checkpoints[0];
  const last = checkpoints[checkpoints.length - 1];
  if (!first || !last) {
    throw new Error("lookupMileAtElapsed requires at least one checkpoint.");
  }
  if (elapsedSec <= first.elapsed_sec) {
    return { mileMarker: first.mile_marker, checkpoint: first };
  }
  for (let i = 0; i < checkpoints.length - 1; i += 1) {
    const current = checkpoints[i];
    const next = checkpoints[i + 1];
    if (current && next && elapsedSec <= next.elapsed_sec) {
      const spanSec = next.elapsed_sec - current.elapsed_sec;
      const ratio = spanSec > 0 ? (elapsedSec - current.elapsed_sec) / spanSec : 0;
      return {
        mileMarker: current.mile_marker + ratio * (next.mile_marker - current.mile_marker),
        checkpoint: ratio < 0.5 ? current : next,
      };
    }
  }
  return { mileMarker: last.mile_marker, checkpoint: last };
}

/** Waiting before departure, arrived after the travel time, en route in between. */
function resolveStatus(secondsFromDeparture: number, travelTimeSec: number): TruckStatus {
  if (secondsFromDeparture < 0) return "waiting";
  if (secondsFromDeparture >= travelTimeSec) return "arrived";
  return "en_route";
}

/**
 * Truck state at slider hour h, synced to floored base_utc:
 * `elapsed = clamp(base_utc + h*3600 - departure_utc, 0, travel_time_sec)`.
 * The mile marker comes from checkpoint ETAs, and the position is placed at that mile's
 * fraction along the drawn display polyline so the truck never cuts across terrain.
 */
export function interpolateTruckPosition(input: TruckInterpolationInput): TruckSnapshot | null {
  const { route, measure, baseUtcIso, departureUtcIso, hourIndex, mapZoom } = input;
  const baseMs = Date.parse(baseUtcIso);
  const departMs = Date.parse(departureUtcIso);
  if (route.checkpoints.length === 0 || Number.isNaN(baseMs) || Number.isNaN(departMs)) {
    return null;
  }

  const secondsFromDeparture = (baseMs + hourIndex * 3_600_000 - departMs) / 1000;
  const elapsedSec = Math.min(Math.max(secondsFromDeparture, 0), route.travel_time_sec);
  const { mileMarker, checkpoint } = lookupMileAtElapsed(route.checkpoints, elapsedSec);
  const fraction = route.distance_miles > 0 ? mileMarker / route.distance_miles : 0;
  const position = pointAlongPolyline(measure, fraction);
  if (!position) {
    return null;
  }

  return {
    lon: position[0],
    lat: position[1],
    mileMarker,
    elapsedSec,
    secondsFromDeparture,
    status: resolveStatus(secondsFromDeparture, route.travel_time_sec),
    headingDeg: headingAlongPolyline(measure, fraction, headingWindowKm(mapZoom, position[1])) ?? 0,
    checkpoint,
  };
}
