import type { RiskLevel } from "@/features/routes/routes.schema";
import { MAP_UI_COLORS, RISK_COLORS } from "@/theme/theme";
import type { CircleColorPaint, CircleNumberPaint } from "@/utils/heatmapPaint";

/** Checkpoint dot radius per risk level: hazardous stretches draw larger so they stand out. */
const CHECKPOINT_RADIUS_PX_BY_LEVEL: Readonly<Record<RiskLevel, number>> = {
  1: 4,
  2: 5.5,
  3: 7,
  4: 8,
  5: 9,
};
const UNFORECASTED_CHECKPOINT_RADIUS_PX = 4.5;
const CHECKPOINT_STROKE_PX = 1.5;

/** Distance from a checkpoint's centre to its outer edge, so popup tips can touch the dot. */
export function getCheckpointEdgeOffsetPx(riskLevel: RiskLevel | null): number {
  const radiusPx =
    riskLevel === null
      ? UNFORECASTED_CHECKPOINT_RADIUS_PX
      : CHECKPOINT_RADIUS_PX_BY_LEVEL[riskLevel];
  return radiusPx + CHECKPOINT_STROKE_PX;
}

export const CHECKPOINT_CIRCLE_PAINT = {
  "circle-radius": [
    "match",
    ["get", "riskLevel"],
    1,
    CHECKPOINT_RADIUS_PX_BY_LEVEL[1],
    2,
    CHECKPOINT_RADIUS_PX_BY_LEVEL[2],
    3,
    CHECKPOINT_RADIUS_PX_BY_LEVEL[3],
    4,
    CHECKPOINT_RADIUS_PX_BY_LEVEL[4],
    5,
    CHECKPOINT_RADIUS_PX_BY_LEVEL[5],
    UNFORECASTED_CHECKPOINT_RADIUS_PX,
  ] as CircleNumberPaint,
  "circle-stroke-width": CHECKPOINT_STROKE_PX,
  "circle-stroke-color": MAP_UI_COLORS.markerStroke,
  "circle-color": [
    "match",
    ["get", "riskLevel"],
    1,
    RISK_COLORS.low,
    2,
    RISK_COLORS.moderate,
    3,
    RISK_COLORS.high,
    4,
    RISK_COLORS.severe,
    5,
    RISK_COLORS.noTravel,
    MAP_UI_COLORS.unforecasted,
  ] as CircleColorPaint,
} as const;
