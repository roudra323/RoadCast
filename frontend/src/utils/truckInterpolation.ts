import type { Checkpoint } from "@/features/routes/routes.schema";

export interface TruckCoordinates {
  readonly lat: number;
  readonly lon: number;
}

/**
 * Interpolate the truck's geographic position at slider hour h in [0, 48],
 * synced to floored base_utc: elapsed = clamp(base_utc + h*3600 - departure_utc, 0, travel_time_sec).
 */
export function interpolateTruckPosition(options: {
  readonly checkpoints: readonly Checkpoint[];
  readonly baseUtcIso: string;
  readonly departureUtcIso: string;
  readonly travelTimeSec: number;
  readonly hourIndex: number;
}): TruckCoordinates | null {
  const { checkpoints, baseUtcIso, departureUtcIso, travelTimeSec, hourIndex } = options;
  const first = checkpoints[0];
  if (!first) {
    return null;
  }
  const last = checkpoints[checkpoints.length - 1] ?? first;
  if (checkpoints.length === 1 || travelTimeSec <= 0) {
    return { lat: first.lat, lon: first.lon };
  }

  const baseMs = Date.parse(baseUtcIso);
  const departMs = Date.parse(departureUtcIso);
  if (Number.isNaN(baseMs) || Number.isNaN(departMs)) {
    return { lat: first.lat, lon: first.lon };
  }

  const sliderInstantMs = baseMs + hourIndex * 3600 * 1000;
  const rawElapsedSec = (sliderInstantMs - departMs) / 1000;
  const targetElapsedSec = Math.min(Math.max(rawElapsedSec, 0), travelTimeSec);

  if (targetElapsedSec <= first.elapsed_sec) {
    return { lat: first.lat, lon: first.lon };
  }
  if (targetElapsedSec >= last.elapsed_sec) {
    return { lat: last.lat, lon: last.lon };
  }

  for (let i = 0; i < checkpoints.length - 1; i += 1) {
    const current = checkpoints[i];
    const next = checkpoints[i + 1];
    if (!current || !next) {
      continue;
    }
    if (targetElapsedSec >= current.elapsed_sec && targetElapsedSec <= next.elapsed_sec) {
      const spanSec = next.elapsed_sec - current.elapsed_sec;
      const ratio = spanSec > 0 ? (targetElapsedSec - current.elapsed_sec) / spanSec : 0;
      return {
        lat: current.lat + ratio * (next.lat - current.lat),
        lon: current.lon + ratio * (next.lon - current.lon),
      };
    }
  }

  return { lat: last.lat, lon: last.lon };
}
