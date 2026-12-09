import { clampHourIndex, HEATMAP_LAST_HOUR_INDEX } from "@/utils/routeComparison";

/**
 * 1x plays one forecast hour per second on every trip, so 2x is always exactly twice as fast
 * and a long haul moves across the map at the same pace as a short one.
 */
export const FORECAST_HOURS_PER_SEC_AT_1X = 1;

export interface PlaybackWindow {
  readonly startHour: number;
  /** Playback keeps going after arrival so the regional forecast plays out to the last hour. */
  readonly endHour: number;
}

/** Departure to the end of the 0–48h axis; uses the whole axis when departure is unknown. */
export function buildPlaybackWindow(departHour: number | null): PlaybackWindow {
  const startHour = clampHourIndex(departHour ?? 0);
  return {
    startHour: startHour < HEATMAP_LAST_HOUR_INDEX ? startHour : 0,
    endHour: HEATMAP_LAST_HOUR_INDEX,
  };
}

/** Forecast hours played per real second at the given speed. */
export function hoursPerSecond(speed: number): number {
  return FORECAST_HOURS_PER_SEC_AT_1X * speed;
}

/** Advance by real elapsed time (frame-rate independent); stops exactly at the window end. */
export function advancePlayback(
  hour: number,
  elapsedMs: number,
  span: PlaybackWindow,
  speed: number,
): { readonly hour: number; readonly reachedEnd: boolean } {
  const next = hour + (hoursPerSecond(speed) * Math.max(0, elapsedMs)) / 1000;
  return next >= span.endHour
    ? { hour: span.endHour, reachedEnd: true }
    : { hour: next, reachedEnd: false };
}

/** Where Play should start: from the current hour if inside the window, else the departure. */
export function playbackStartHour(hour: number, span: PlaybackWindow): number {
  return hour >= span.startHour && hour < span.endHour ? hour : span.startHour;
}
