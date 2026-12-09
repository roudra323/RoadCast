import { describe, expect, it } from "vitest";
import { RISK_COLORS } from "@/theme/theme";
import { makeCheckpoint, makeRoute } from "@/utils/__tests__/fixtures";
import { buildRouteWarning } from "@/utils/routeWarning";

const metrics = {
  no_travel_miles: 0,
  severe_miles: 34,
  high_miles: 10,
  moderate_miles: 0,
  low_miles: 56,
  avg_risk: 1.9,
  forecast_coverage_pct: 100,
};

describe("buildRouteWarning", () => {
  it("returns null when no mile is High or worse", () => {
    expect(buildRouteWarning(makeRoute())).toBeNull();
  });

  it("describes the worst tier's first checkpoint with its time, mile and cause", () => {
    const route = makeRoute({
      metrics,
      checkpoints: [
        makeCheckpoint({ index: 0, risk_level: 3, elapsed_sec: 1800, mile_marker: 25 }),
        makeCheckpoint({
          index: 1,
          risk_level: 4,
          elapsed_sec: 3 * 3600 + 10 * 60,
          mile_marker: 212.4,
          trigger_reason: "Wind 48.2 mph",
        }),
      ],
    });
    const warning = buildRouteWarning(route);
    expect(warning).toMatchObject({ level: 4, label: "Severe", color: RISK_COLORS.severe });
    expect(warning?.sentence).toBe(
      "Severe conditions about 3h 10m after departure, near mile 212 (Wind 48.2 mph). " +
        "34 mi of the route at this level.",
    );
    expect(warning?.checkpoint?.index).toBe(1);
  });

  it("says 'at departure' for a hazard in the first minutes", () => {
    const route = makeRoute({
      metrics: { ...metrics, severe_miles: 0 },
      checkpoints: [makeCheckpoint({ risk_level: 3, elapsed_sec: 120, mile_marker: 2 })],
    });
    expect(buildRouteWarning(route)?.sentence).toBe(
      "High conditions at departure, near mile 2. 10 mi of the route at this level.",
    );
  });
});
