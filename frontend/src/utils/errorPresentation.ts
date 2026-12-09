import { ZodError } from "zod";
import { ApiError } from "@/lib/axios";

export type ErrorSeverity = "error" | "warning";

export interface ErrorPresentation {
  readonly code: string;
  readonly title: string;
  readonly message: string;
  readonly hint: string | null;
  readonly severity: ErrorSeverity;
  readonly retryable: boolean;
  readonly retryAfterSec: number | null;
}

interface CodeCopy {
  readonly title: string;
  readonly hint: string | null;
  readonly severity: ErrorSeverity;
  readonly retryable: boolean;
}

const CODE_COPY: Readonly<Record<string, CodeCopy>> = {
  validation_error: {
    title: "Check your trip details",
    hint: "Fix the highlighted value and analyze again.",
    severity: "warning",
    retryable: false,
  },
  invalid_departure: {
    title: "Departure time not allowed",
    hint: "Pick a departure from now up to 7 days ahead, in the origin's local time.",
    severity: "warning",
    retryable: false,
  },
  same_location: {
    title: "Origin and destination match",
    hint: "Choose a destination at least a mile away.",
    severity: "warning",
    retryable: false,
  },
  rate_limited: {
    title: "Too many requests",
    hint: "RoadCast limits how often trips can be analyzed. Wait a moment, then retry.",
    severity: "warning",
    retryable: true,
  },
  upstream_rate_limited: {
    title: "Data provider is busy",
    hint: "A routing or weather provider hit its rate limit. Try again in a minute.",
    severity: "warning",
    retryable: true,
  },
  no_route_found: {
    title: "No truck route found",
    hint: "Both points must be reachable by road (no islands or ocean crossings).",
    severity: "warning",
    retryable: false,
  },
  routing_unavailable: {
    title: "Routing service unavailable",
    hint: "TomTom truck routing did not respond properly. Try again shortly.",
    severity: "error",
    retryable: true,
  },
  geocode_unavailable: {
    title: "Location search unavailable",
    hint: "Place suggestions are temporarily down. Try again shortly.",
    severity: "error",
    retryable: true,
  },
  weather_unavailable: {
    title: "Weather service unavailable",
    hint: "Open-Meteo forecasts could not be loaded. Try again shortly.",
    severity: "error",
    retryable: true,
  },
  provider_not_configured: {
    title: "Server not configured",
    hint: "The server is missing its routing provider key. Contact the administrator.",
    severity: "error",
    retryable: false,
  },
  internal_error: {
    title: "Server error",
    hint: "Something broke on our side. Try again; if it keeps happening, report it.",
    severity: "error",
    retryable: true,
  },
  network_error: {
    title: "Can't reach RoadCast",
    hint: "Check your connection or whether the API server is running.",
    severity: "error",
    retryable: true,
  },
  invalid_response: {
    title: "Unexpected server response",
    hint: "The server replied in a format this app does not understand. Try again.",
    severity: "error",
    retryable: true,
  },
};

const FALLBACK_COPY: CodeCopy = {
  title: "Request failed",
  hint: null,
  severity: "error",
  retryable: true,
};

/** Positive `retry_after_sec` from an error's details, or null. */
function readRetryAfterSec(details: unknown): number | null {
  if (typeof details !== "object" || details === null || !("retry_after_sec" in details)) {
    return null;
  }
  const value = details.retry_after_sec;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/** Combine an error code and message with the matching user-facing copy. */
function present(code: string, message: string, retryAfterSec: number | null): ErrorPresentation {
  const copy = CODE_COPY[code] ?? FALLBACK_COPY;
  return { code, message, retryAfterSec, ...copy };
}

/** Map any thrown value (ApiError, Zod parse failure, unknown) to user-facing toast copy. */
export function describeError(error: unknown): ErrorPresentation {
  if (error instanceof ApiError) {
    return present(error.code, error.message, readRetryAfterSec(error.details));
  }
  if (error instanceof ZodError) {
    return present("invalid_response", "The server response failed validation.", null);
  }
  const message = error instanceof Error && error.message ? error.message : "Unknown error.";
  return present("client_error", message, null);
}

/** Only retry transient failures; 4xx answers (bad input, throttles) will not change on retry. */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  if (error instanceof ZodError) return false;
  if (error instanceof ApiError && error.status !== null && error.status < 500) return false;
  return true;
}
