import { describe, expect, it } from "vitest";
import { CHECKPOINT_CIRCLE_PAINT, getCheckpointEdgeOffsetPx } from "@/utils/checkpointPaint";

describe("checkpointPaint", () => {
  it("offsets popups to the drawn dot edge (radius + stroke) for every risk level", () => {
    const radiusPaint = CHECKPOINT_CIRCLE_PAINT["circle-radius"];
    if (!Array.isArray(radiusPaint)) throw new Error("expected a match expression");
    const radiusExpr: readonly unknown[] = radiusPaint;
    const stroke = CHECKPOINT_CIRCLE_PAINT["circle-stroke-width"];
    // ["match", input, level1, radius1, ..., level5, radius5, fallback]
    const cases = radiusExpr.slice(2, -1);
    for (let i = 0; i < cases.length; i += 2) {
      const level = cases[i];
      const radius = cases[i + 1];
      if (level !== 1 && level !== 2 && level !== 3 && level !== 4 && level !== 5) {
        throw new Error(`unexpected match label ${String(level)}`);
      }
      expect(getCheckpointEdgeOffsetPx(level)).toBe(Number(radius) + stroke);
    }
    expect(cases).toHaveLength(10);
    expect(getCheckpointEdgeOffsetPx(null)).toBe(Number(radiusExpr.at(-1)) + stroke);
  });

  it("draws hazardous checkpoints larger than Low ones", () => {
    expect(getCheckpointEdgeOffsetPx(5)).toBeGreaterThan(getCheckpointEdgeOffsetPx(3));
    expect(getCheckpointEdgeOffsetPx(3)).toBeGreaterThan(getCheckpointEdgeOffsetPx(1));
  });
});
