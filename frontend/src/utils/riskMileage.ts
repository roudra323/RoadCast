import type { RiskLevel, RouteMetrics } from "@/features/routes/routes.schema";
import { MAP_UI_COLORS, RISK_COLORS } from "@/theme/theme";

export type RiskMileageKey = "low" | "moderate" | "high" | "severe" | "noTravel" | "uncovered";

export interface RiskMileageSegment {
  readonly key: RiskMileageKey;
  readonly label: string;
  readonly miles: number;
  readonly pct: number;
  readonly color: string;
}

/** A hazardous tier present on a route, worst first, used for clickable hazard chips. */
export interface HazardMileage {
  readonly level: RiskLevel;
  readonly label: string;
  readonly miles: number;
  readonly color: string;
}

const MIN_SEGMENT_MILES = 0.05;
const MIN_UNCOVERED_MILES = 0.5;

/** Proportional risk-bar segments from backend tier mileage, plus any no-forecast tail. */
export function buildRiskMileageSegments(
  metrics: RouteMetrics,
  totalDistanceMiles: number,
): readonly RiskMileageSegment[] {
  const coveredMiles =
    metrics.low_miles +
    metrics.moderate_miles +
    metrics.high_miles +
    metrics.severe_miles +
    metrics.no_travel_miles;
  const uncoveredMiles = Math.max(0, totalDistanceMiles - coveredMiles);
  const denom = Math.max(totalDistanceMiles, coveredMiles, 0.01);

  const candidates: readonly Omit<RiskMileageSegment, "pct">[] = [
    { key: "low", label: "Low", miles: metrics.low_miles, color: RISK_COLORS.low },
    {
      key: "moderate",
      label: "Moderate",
      miles: metrics.moderate_miles,
      color: RISK_COLORS.moderate,
    },
    { key: "high", label: "High", miles: metrics.high_miles, color: RISK_COLORS.high },
    { key: "severe", label: "Severe", miles: metrics.severe_miles, color: RISK_COLORS.severe },
    {
      key: "noTravel",
      label: "No Travel",
      miles: metrics.no_travel_miles,
      color: RISK_COLORS.noTravel,
    },
    ...(uncoveredMiles >= MIN_UNCOVERED_MILES
      ? [
          {
            key: "uncovered" as const,
            label: "No Forecast",
            miles: uncoveredMiles,
            color: MAP_UI_COLORS.uncoveredBar,
          },
        ]
      : []),
  ];

  return candidates
    .filter((seg) => seg.miles > MIN_SEGMENT_MILES)
    .map((seg) => ({ ...seg, pct: (seg.miles / denom) * 100 }));
}

/** High / Severe / No Travel mileage present on a route, ordered worst first. */
export function listHazardMileage(metrics: RouteMetrics): readonly HazardMileage[] {
  const hazards: readonly HazardMileage[] = [
    { level: 5, label: "No Travel", miles: metrics.no_travel_miles, color: RISK_COLORS.noTravel },
    { level: 4, label: "Severe", miles: metrics.severe_miles, color: RISK_COLORS.severe },
    { level: 3, label: "High", miles: metrics.high_miles, color: RISK_COLORS.high },
  ];
  return hazards.filter((hazard) => hazard.miles > MIN_SEGMENT_MILES);
}
