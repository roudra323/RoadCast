import { describe, expect, it } from "vitest";
import type { WeatherMetric } from "@/features/routes/routes.schema";
import { MAX_WEATHER_BADGES, selectWeatherBadges } from "@/utils/weatherBadges";
import { makeCheckpoint } from "@/utils/__tests__/fixtures";

/** Checkpoints numbered in order, each with the given trigger metrics. */
function makeRun(metricsList: readonly (readonly WeatherMetric[])[]) {
  return metricsList.map((metrics, index) =>
    makeCheckpoint({ index, trigger_metrics: [...metrics] }),
  );
}

describe("selectWeatherBadges", () => {
  it("places one badge where each stretch of the same weather starts", () => {
    const badges = selectWeatherBadges(makeRun([[], ["wind"], ["wind"], ["snow"], ["snow"], []]));
    expect(badges.map((badge) => [badge.checkpoint.index, badge.metrics])).toEqual([
      [1, ["wind"]],
      [3, ["snow"]],
    ]);
  });

  it("starts a new badge after a calm gap, even for the same weather", () => {
    const badges = selectWeatherBadges(makeRun([["rain"], [], ["rain"]]));
    expect(badges.map((badge) => badge.checkpoint.index)).toEqual([0, 2]);
  });

  it("keeps tied hazards together on one badge", () => {
    const badges = selectWeatherBadges(makeRun([["wind", "rain"]]));
    expect(badges[0]?.metrics).toEqual(["wind", "rain"]);
  });

  it("caps the number of badges", () => {
    const alternating = Array.from({ length: 40 }, (_unused, i): readonly WeatherMetric[] =>
      i % 2 === 0 ? ["wind"] : ["snow"],
    );
    expect(selectWeatherBadges(makeRun(alternating))).toHaveLength(MAX_WEATHER_BADGES);
  });
});
