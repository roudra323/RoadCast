/**
 * Geography-anchored time formatting helpers (never rely on viewer browser timezone).
 */

import dayjs, { type Dayjs } from "dayjs";
import utc from "dayjs/plugin/utc";

dayjs.extend(utc);

export const DEPARTURE_LOCAL_FORMAT = "YYYY-MM-DDTHH:mm";
export const DEPARTURE_DISPLAY_FORMAT = "MMM D, YYYY h:mm A";

const RAW_WALL_CLOCK_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

/** Validate an IANA timezone string via Intl, falling back safely to `"UTC"`. */
export function normalizeIanaTimeZone(ianaTimeZone: string | undefined): string {
  if (!ianaTimeZone) {
    return "UTC";
  }
  try {
    return Intl.DateTimeFormat("en-US", { timeZone: ianaTimeZone }).resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

/**
 * Resolve current wall-clock `YYYY-MM-DDTHH:mm` in `ianaTimeZone` via `Intl.DateTimeFormat`,
 * avoiding Day.js `plugin/timezone` host-browser DST formatting bugs.
 */
export function getOriginNowWallClock(
  ianaTimeZone: string,
  referenceEpochMs: number = Date.now(),
): string {
  const validTz = normalizeIanaTimeZone(ianaTimeZone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: validTz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(referenceEpochMs));

  const getPart = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "00";

  const year = getPart("year");
  const month = getPart("month");
  const day = getPart("day");
  const rawHour = getPart("hour");
  const hour = rawHour === "24" ? "00" : rawHour;
  const minute = getPart("minute");
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

/**
 * Parse a raw timezone-naive `YYYY-MM-DDTHH:mm` string into a UTC-mode Dayjs carrier.
 * Using `dayjs.utc` keeps MUI DateTimePicker immune to Day.js 1.11.23's host-browser
 * DST bug while `getOriginNowWallClock` anchors Today, `referenceDate`, and defaults to `originTz`.
 */
export function parseDepartureLocal(departureLocal: string): Dayjs | null {
  if (!departureLocal || !RAW_WALL_CLOCK_REGEX.test(departureLocal)) {
    return null;
  }
  const parsed = dayjs.utc(departureLocal);
  return parsed.isValid() ? parsed : null;
}

/** Serialize a picked UTC-mode Dayjs value back to a raw wall-clock `YYYY-MM-DDTHH:mm` string. */
export function formatDepartureLocal(value: Dayjs | null): string {
  return value && value.isValid() ? value.utc().format(DEPARTURE_LOCAL_FORMAT) : "";
}

/** Return a default departure `YYYY-MM-DDTHH:mm` ~30m ahead in `ianaTimeZone`, snapped to 15m. */
export function getDefaultDepartureLocal(
  ianaTimeZone: string,
  referenceEpochMs: number = Date.now(),
): string {
  const futureEpochMs = referenceEpochMs + 30 * 60_000;
  const wallClock = getOriginNowWallClock(ianaTimeZone, futureEpochMs);
  const rawMinute = Number(wallClock.slice(14, 16));
  const snappedMinute = String(Math.floor(rawMinute / 15) * 15).padStart(2, "0");
  return `${wallClock.slice(0, 14)}${snappedMinute}`;
}

/** Date to read a zone's abbreviation on: the departure date (at noon or later, so it never slips a day), or now. */
function parseLocalDateAnchor(departureLocal?: string): Date {
  if (!departureLocal) {
    return new Date();
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(departureLocal);
  if (!match) {
    return new Date();
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  // Noon UTC on the selected calendar date safely avoids midnight boundary flips across US/global zones.
  return new Date(Date.UTC(year, month - 1, day, Math.max(hour, 12), minute));
}

/** Zone abbreviation (e.g. MST or MDT) on the departure date, so daylight saving is right. */
export function getTimeZoneAbbreviation(ianaTimeZone: string, departureLocal?: string): string {
  try {
    const anchorDate = parseLocalDateAnchor(departureLocal);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: ianaTimeZone,
      timeZoneName: "short",
    }).formatToParts(anchorDate);
    const tzPart = parts.find((part) => part.type === "timeZoneName");
    return tzPart ? tzPart.value : ianaTimeZone;
  } catch {
    return ianaTimeZone;
  }
}

/** Zone abbreviation in effect at a UTC instant. */
export function getUtcInstantTzAbbreviation(utcIsoString: string, ianaTimeZone: string): string {
  const date = new Date(utcIsoString);
  if (Number.isNaN(date.getTime())) {
    return normalizeIanaTimeZone(ianaTimeZone);
  }
  try {
    const validTz = normalizeIanaTimeZone(ianaTimeZone);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: validTz,
      timeZoneName: "short",
    }).formatToParts(date);
    const tzPart = parts.find((part) => part.type === "timeZoneName");
    return tzPart ? tzPart.value : validTz;
  } catch {
    return ianaTimeZone;
  }
}

/** Format a UTC instant as a short date and time in the given zone, e.g. "Dec 11, 6:47 AM MST". */
export function formatUtcInTimeZone(utcIsoString: string, ianaTimeZone: string): string {
  const date = new Date(utcIsoString);
  if (Number.isNaN(date.getTime())) {
    return utcIsoString;
  }
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: ianaTimeZone,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/** Duration as "45m" or "8h 02m"; negatives show as 0m. */
export function formatDurationSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  if (hours === 0) {
    return `${minutes}m`;
  }
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

/** `19560` -> `"+5h 26m"`, `-600` -> `"−10m"` (true minus sign), under a minute -> `"±0m"`. */
export function formatSignedDurationSeconds(deltaSeconds: number): string {
  const magnitude = formatDurationSeconds(Math.abs(deltaSeconds));
  if (magnitude === "0m") {
    return "±0m";
  }
  return `${deltaSeconds < 0 ? "−" : "+"}${magnitude}`;
}

/** `"2026-12-08T12:45"` -> `"Dec 8, 12:45 PM"`; the raw origin wall clock is never re-zoned. */
export function formatDepartureLocalShort(departureLocal: string): string {
  const parsed = parseDepartureLocal(departureLocal);
  return parsed ? parsed.format("MMM D, h:mm A") : departureLocal;
}
