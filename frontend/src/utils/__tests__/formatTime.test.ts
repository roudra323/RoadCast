import { describe, expect, it } from "vitest";
import type { Checkpoint } from "@/features/routes/routes.schema";
import {
  DEPARTURE_DISPLAY_FORMAT,
  formatDepartureLocal,
  formatDurationSeconds,
  getDefaultDepartureLocal,
  getOriginNowWallClock,
  getTimeZoneAbbreviation,
  normalizeIanaTimeZone,
  parseDepartureLocal,
} from "@/utils/formatTime";
import { buildHeatmapGeoJson, getHeatmapPropertyKey } from "@/utils/heatmapGeoJson";
import { interpolateTruckPosition } from "@/utils/truckInterpolation";

describe("formatTime utilities", () => {
  it("resolves date-aware origin timezone abbreviations across winter (PST) and summer (PDT)", () => {
    expect(getTimeZoneAbbreviation("America/Los_Angeles", "2026-12-08T08:00")).toBe("PST");
    expect(getTimeZoneAbbreviation("America/Los_Angeles", "2026-06-15T08:00")).toBe("PDT");
  });

  it("formats durations cleanly without timezone drift", () => {
    expect(formatDurationSeconds(56_400)).toBe("15h 40m");
    expect(formatDurationSeconds(2_700)).toBe("45m");
  });

  it("round-trips departure_local wall-clock strings and formats display tokens properly", () => {
    const parsed = parseDepartureLocal("2026-12-08T08:00");
    expect(parsed?.format(DEPARTURE_DISPLAY_FORMAT)).toBe("Dec 8, 2026 8:00 AM");
    expect(formatDepartureLocal(parsed)).toBe("2026-12-08T08:00");
    expect(formatDepartureLocal(parseDepartureLocal("2026-06-15T23:45"))).toBe("2026-06-15T23:45");
  });

  it("preserves wall-clock hours in non-DST origin zones regardless of viewer browser DST", () => {
    // 2026-03-08 02:30 is skipped in America/New_York but valid in America/Phoenix (no DST).
    const phoenix = parseDepartureLocal("2026-03-08T02:30");
    expect(phoenix?.hour()).toBe(2);
    expect(formatDepartureLocal(phoenix)).toBe("2026-03-08T02:30");
  });

  it("anchors Today wall-clock and default departure to originTz even when UTC is next calendar day", () => {
    expect(normalizeIanaTimeZone("America/Denver")).toBe("America/Denver");
    expect(normalizeIanaTimeZone("Invalid/Zone")).toBe("UTC");
    expect(normalizeIanaTimeZone(undefined)).toBe("UTC");

    // 2026-12-09T02:10Z is still Dec 8 (18:10 PST) in Los Angeles; +30m -> 18:40 -> snaps to 18:30.
    const dec9UtcEarly = Date.UTC(2026, 11, 9, 2, 10);
    expect(getOriginNowWallClock("America/Los_Angeles", dec9UtcEarly)).toBe("2026-12-08T18:10");
    expect(getDefaultDepartureLocal("America/Los_Angeles", dec9UtcEarly)).toBe("2026-12-08T18:30");
  });

  it("rejects blank, malformed, or timezone-offset strings in parseDepartureLocal", () => {
    expect(parseDepartureLocal("")).toBeNull();
    expect(parseDepartureLocal("2026-12-08T16:00:00Z")).toBeNull();
    expect(parseDepartureLocal("2026-12-08T08:00+06:00")).toBeNull();
    expect(formatDepartureLocal(null)).toBe("");
  });
});

describe("heatmapGeoJson utilities", () => {
  it("flattens hourly arrays onto single GeoJSON point features", () => {
    const fc = buildHeatmapGeoJson({
      status: "ok",
      base_utc: "2026-12-08T16:00:00Z",
      hours: 2,
      grid_step_deg: 0.4,
      points: [
        {
          lat: 37.1,
          lon: -113.6,
          risk: [1, 4],
          wind: [18.5, 42.0],
          rain: [0, 0.3],
          snow: [0, 0],
        },
      ],
    });

    const firstFeature = fc.features[0];
    expect(firstFeature?.properties[getHeatmapPropertyKey("risk", 1)]).toBe(4);
    expect(firstFeature?.properties[getHeatmapPropertyKey("wind", 1)]).toBe(42.0);
    expect(firstFeature?.properties[getHeatmapPropertyKey("rain", 1)]).toBe(0.3);
  });
});

describe("truckInterpolation", () => {
  const sampleCheckpoints: readonly Checkpoint[] = [
    {
      index: 0,
      mile_marker: 0,
      segment_miles: 12.5,
      lat: 34.0,
      lon: -118.0,
      elapsed_sec: 0,
      eta_utc: "2026-12-08T16:30:00Z",
      local_tz: "America/Los_Angeles",
      forecast_available: true,
      stale: false,
      weather: null,
      risk_level: 1,
      risk_label: "Low",
      trigger_reason: null,
    },
    {
      index: 1,
      mile_marker: 50,
      segment_miles: 12.5,
      lat: 35.0,
      lon: -117.0,
      elapsed_sec: 3600,
      eta_utc: "2026-12-08T17:30:00Z",
      local_tz: "America/Los_Angeles",
      forecast_available: true,
      stale: false,
      weather: null,
      risk_level: 1,
      risk_label: "Low",
      trigger_reason: null,
    },
  ];

  it("syncs half-hour departure offsets against floored base_utc accurately", () => {
    // base_utc is 16:00Z while departure is 16:30Z -> at slider +1h (17:00Z), truck is 30m (0.5) into segment!
    const posAtHour1 = interpolateTruckPosition({
      checkpoints: sampleCheckpoints,
      baseUtcIso: "2026-12-08T16:00:00Z",
      departureUtcIso: "2026-12-08T16:30:00Z",
      travelTimeSec: 3600,
      hourIndex: 1,
    });

    expect(posAtHour1?.lat).toBeCloseTo(34.5, 5);
    expect(posAtHour1?.lon).toBeCloseTo(-117.5, 5);
  });
});
