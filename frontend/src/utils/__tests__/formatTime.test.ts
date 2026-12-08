import { describe, expect, it } from "vitest";
import {
  DEPARTURE_DISPLAY_FORMAT,
  formatDepartureLocal,
  formatDepartureLocalShort,
  formatDurationSeconds,
  formatSignedDurationSeconds,
  getDefaultDepartureLocal,
  getOriginNowWallClock,
  getTimeZoneAbbreviation,
  getUtcInstantTzAbbreviation,
  normalizeIanaTimeZone,
  parseDepartureLocal,
} from "@/utils/formatTime";
import {
  buildHeatmapGeoJson,
  getHeatmapMeanLatitude,
  getHeatmapPropertyKey,
} from "@/utils/heatmapGeoJson";

describe("formatTime utilities", () => {
  it("resolves date-aware origin timezone abbreviations across winter (PST) and summer (PDT)", () => {
    expect(getTimeZoneAbbreviation("America/Los_Angeles", "2026-12-08T08:00")).toBe("PST");
    expect(getTimeZoneAbbreviation("America/Los_Angeles", "2026-06-15T08:00")).toBe("PDT");
    expect(getUtcInstantTzAbbreviation("2026-12-08T16:00:00Z", "America/Los_Angeles")).toBe("PST");
    expect(getUtcInstantTzAbbreviation("2026-12-09T07:40:00Z", "America/Denver")).toBe("MST");
  });

  it("formats durations cleanly without timezone drift", () => {
    expect(formatDurationSeconds(56_400)).toBe("15h 40m");
    expect(formatDurationSeconds(2_700)).toBe("45m");
  });

  it("formats signed route deltas with a true minus sign", () => {
    expect(formatSignedDurationSeconds(19_560)).toBe("+5h 26m");
    expect(formatSignedDurationSeconds(-600)).toBe("\u221210m");
    expect(formatSignedDurationSeconds(0)).toBe("±0m");
  });

  it("formats raw departure wall clocks without re-zoning them", () => {
    expect(formatDepartureLocalShort("2026-12-08T12:45")).toBe("Dec 8, 12:45 PM");
    expect(formatDepartureLocalShort("not-a-date")).toBe("not-a-date");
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
    expect(firstFeature?.geometry.coordinates).toEqual([-113.6, 37.1]);
  });

  it("floors fractional playback hours onto whole-hour property keys", () => {
    expect(getHeatmapPropertyKey("wind", 7.9)).toBe("w7");
    expect(getHeatmapPropertyKey("snow", -1)).toBe("s0");
  });

  it("averages corridor grid latitude and tolerates empty grids", () => {
    const base = {
      status: "ok" as const,
      base_utc: "2026-12-08T16:00:00Z",
      hours: 1,
      grid_step_deg: 0.4,
    };
    const point = { lon: -110, risk: [1], wind: [0], rain: [0], snow: [0] };
    expect(getHeatmapMeanLatitude({ ...base, points: [] })).toBe(0);
    expect(
      getHeatmapMeanLatitude({
        ...base,
        points: [
          { ...point, lat: 34 },
          { ...point, lat: 40 },
        ],
      }),
    ).toBe(37);
  });
});
