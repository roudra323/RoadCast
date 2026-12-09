import { describe, expect, it } from "vitest";
import {
  advancePlayback,
  FORECAST_HOURS_PER_SEC_AT_1X,
  buildPlaybackWindow,
  hoursPerSecond,
  playbackStartHour,
} from "@/utils/playbackMath";

describe("buildPlaybackWindow", () => {
  it("runs from departure past arrival to the end of the forecast axis", () => {
    expect(buildPlaybackWindow(2.5)).toEqual({ startHour: 2.5, endHour: 48 });
  });

  it("falls back to the whole axis when departure is unknown or off the axis", () => {
    expect(buildPlaybackWindow(null)).toEqual({ startHour: 0, endHour: 48 });
    expect(buildPlaybackWindow(60)).toEqual({ startHour: 0, endHour: 48 });
  });
});

describe("hoursPerSecond", () => {
  it("plays one forecast hour per second at 1x on every trip", () => {
    expect(FORECAST_HOURS_PER_SEC_AT_1X).toBe(1);
    expect(hoursPerSecond(1)).toBe(1);
  });

  it("makes 2x exactly twice as fast", () => {
    expect(hoursPerSecond(2)).toBe(2 * hoursPerSecond(1));
  });
});

describe("advancePlayback", () => {
  const span = { startHour: 0, endHour: 20 };

  it("moves by elapsed time, not frame count", () => {
    expect(advancePlayback(0, 1000, span, 1)).toEqual({ hour: 1, reachedEnd: false });
    expect(advancePlayback(0, 500, span, 1).hour).toBeCloseTo(0.5);
  });

  it("keeps going through arrival and stops exactly at the window end", () => {
    expect(advancePlayback(11.9, 1000, span, 1)).toEqual({ hour: 12.9, reachedEnd: false });
    expect(advancePlayback(19.9, 1000, span, 1)).toEqual({ hour: 20, reachedEnd: true });
  });

  it("ignores negative elapsed time", () => {
    expect(advancePlayback(3, -50, span, 1)).toEqual({ hour: 3, reachedEnd: false });
  });
});

describe("playbackStartHour", () => {
  const span = { startHour: 2, endHour: 48 };

  it("resumes from the current hour inside the window", () => {
    expect(playbackStartHour(5, span)).toBe(5);
  });

  it("resumes after arrival, and restarts at departure from the end or outside the window", () => {
    expect(playbackStartHour(30, span)).toBe(30);
    expect(playbackStartHour(48, span)).toBe(2);
    expect(playbackStartHour(0, span)).toBe(2);
  });
});
