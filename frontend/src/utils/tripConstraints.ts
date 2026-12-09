import { getOriginNowWallClock } from "@/utils/formatTime";
import { haversineKm } from "@/utils/routeGeometry";

/** Mirrors the backend `same_location` guard (routing/api/serializers.py). */
export const MIN_TRIP_DISTANCE_KM = 1.609_344;
/** Mirrors the backend 7-day forecast horizon (routing/services/timezones.py). */
export const MAX_DEPARTURE_HORIZON_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PlacePoint {
  readonly lat: number;
  readonly lon: number;
}

/** A place picked in the trip form, before any route exists; drives the map's draft pins. */
export interface PickedPlace extends PlacePoint {
  readonly label: string;
}

/** True when two picked places are under a mile apart, i.e. there is no trip to analyze. */
export function isSamePlace(a: PlacePoint, b: PlacePoint): boolean {
  return haversineKm([a.lon, a.lat], [b.lon, b.lat]) < MIN_TRIP_DISTANCE_KM;
}

export interface DepartureWindow {
  /** Earliest allowed wall clock (`YYYY-MM-DDTHH:mm`) in the origin timezone: now. */
  readonly earliestLocal: string;
  /** Latest allowed wall clock in the origin timezone: now + 7 days. */
  readonly latestLocal: string;
}

/** Allowed departure range in the origin's wall clock: now until 7 days ahead. */
export function getDepartureWindow(originTz: string, nowMs: number = Date.now()): DepartureWindow {
  return {
    earliestLocal: getOriginNowWallClock(originTz, nowMs),
    latestLocal: getOriginNowWallClock(originTz, nowMs + MAX_DEPARTURE_HORIZON_DAYS * DAY_MS),
  };
}

/** Explain why a departure is outside the window, or null when it is allowed. */
export function checkDepartureLocal(
  departureLocal: string,
  originTz: string,
  nowMs: number = Date.now(),
): string | null {
  const { earliestLocal, latestLocal } = getDepartureWindow(originTz, nowMs);
  // Zero-padded `YYYY-MM-DDTHH:mm` strings in one timezone sort chronologically.
  const minuteLocal = departureLocal.slice(0, 16);
  if (minuteLocal < earliestLocal) {
    return "Departure can't be in the past (origin local time).";
  }
  if (minuteLocal > latestLocal) {
    return `Departure must be within ${MAX_DEPARTURE_HORIZON_DAYS} days (weather forecast limit).`;
  }
  return null;
}
