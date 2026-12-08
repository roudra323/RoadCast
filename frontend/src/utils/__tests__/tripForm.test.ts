import { describe, expect, it } from "vitest";
import { EMPTY_TRIP_FORM, tripFormSchema } from "@/features/routes/tripForm.schema";
import { getOriginNowWallClock } from "@/utils/formatTime";
import { checkDepartureLocal, getDepartureWindow, isSamePlace } from "@/utils/tripConstraints";

const LA_TZ = "America/Los_Angeles";
// 2026-12-09 18:00 UTC = 10:00 PST.
const NOW_MS = Date.UTC(2026, 11, 9, 18, 0);
const HOUR_MS = 3_600_000;

const filledTrip = () => ({
  ...EMPTY_TRIP_FORM,
  origin: { lat: 34.0522, lon: -118.2437, label: "Los Angeles, CA", timezone: LA_TZ },
  destination: { lat: 39.7392, lon: -104.9903, label: "Denver, CO", timezone: "America/Denver" },
  departure_local: getOriginNowWallClock(LA_TZ, Date.now() + 2 * HOUR_MS),
  load_weight_lb: 42_000,
});

const issuesFor = (values: unknown) => {
  const result = tripFormSchema.safeParse(values);
  return result.success ? {} : result.error.flatten().fieldErrors;
};

describe("empty trip form", () => {
  it("starts blank and asks for every required field", () => {
    expect(EMPTY_TRIP_FORM.origin.label).toBe("");
    expect(EMPTY_TRIP_FORM.load_weight_lb).toBeNull();
    const issues = issuesFor(EMPTY_TRIP_FORM);
    expect(Object.keys(issues).sort()).toEqual([
      "departure_local",
      "destination",
      "load_weight_lb",
      "origin",
    ]);
    expect(issues.load_weight_lb).toEqual(["Enter the cargo load weight."]);
    expect(issues.departure_local).toEqual(["Pick a departure date and time."]);
  });

  it("accepts a filled trip and outputs a strict request", () => {
    const result = tripFormSchema.safeParse(filledTrip());
    expect(result.success).toBe(true);
    expect(result.data?.load_weight_lb).toBe(42_000);
  });
});

describe("cargo load weight", () => {
  it.each([
    [0, true],
    [150_000, true],
    [150_001, false],
    [-1, false],
    [1200.5, false],
  ])("weight %s lb valid=%s", (load_weight_lb, valid) => {
    expect(tripFormSchema.safeParse({ ...filledTrip(), load_weight_lb }).success).toBe(valid);
  });
});

describe("departure window", () => {
  it("rejects the past and beyond 7 days, in the origin's own clock", () => {
    const { earliestLocal, latestLocal } = getDepartureWindow(LA_TZ, NOW_MS);
    expect(earliestLocal).toBe("2026-12-09T10:00");
    expect(latestLocal).toBe("2026-12-16T10:00");
    expect(checkDepartureLocal("2026-12-09T09:59", LA_TZ, NOW_MS)).toMatch(/past/);
    expect(checkDepartureLocal("2026-12-09T10:00", LA_TZ, NOW_MS)).toBeNull();
    expect(checkDepartureLocal("2026-12-16T10:00", LA_TZ, NOW_MS)).toBeNull();
    expect(checkDepartureLocal("2026-12-16T10:05", LA_TZ, NOW_MS)).toMatch(/7 days/);
    // Same instant is 13:00 in New York: a 12:00 NY departure is already past there.
    expect(checkDepartureLocal("2026-12-09T12:00", "America/New_York", NOW_MS)).toMatch(/past/);
  });

  it("blocks a past departure on the form itself", () => {
    const past = getOriginNowWallClock(LA_TZ, Date.now() - HOUR_MS);
    expect(issuesFor({ ...filledTrip(), departure_local: past }).departure_local).toEqual([
      "Departure can't be in the past (origin local time).",
    ]);
  });
});

describe("same place guard", () => {
  it("treats points under a mile apart as the same place", () => {
    const la = { lat: 34.0522, lon: -118.2437 };
    expect(isSamePlace(la, { lat: 34.053, lon: -118.244 })).toBe(true);
    expect(isSamePlace(la, { lat: 34.0522, lon: -118.2 })).toBe(false);
    const trip = filledTrip();
    expect(issuesFor({ ...trip, destination: { ...trip.origin } }).destination).toEqual([
      "Destination must be different from the origin.",
    ]);
  });
});
