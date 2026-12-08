/**
 * Geography-anchored time formatting helpers (never rely on viewer browser timezone).
 */

import dayjs, { type Dayjs } from "dayjs";
import utc from "dayjs/plugin/utc";

dayjs.extend(utc);

export const DEPARTURE_LOCAL_FORMAT = "YYYY-MM-DDTHH:mm";
export const DEPARTURE_DISPLAY_FORMAT = "MMM D, YYYY h:mm A";

const RAW_WALL_CLOCK_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

/**
 * Parse a raw timezone-naive `YYYY-MM-DDTHH:mm` string into a UTC-mode Dayjs value.
 * Using UTC mode inside MUI DateTimePicker (`timezone="UTC"`) keeps the picker acting
 * as a pure wall-clock calendar immune to the viewer's browser DST transitions.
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

export function formatDurationSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  if (hours === 0) {
    return `${minutes}m`;
  }
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}
