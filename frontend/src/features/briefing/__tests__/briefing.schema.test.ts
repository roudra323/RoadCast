import { describe, expect, it } from "vitest";
import { tripBriefingSchema } from "@/features/briefing/briefing.schema";

const VALID = {
  analysis_id: "7f3c9a2e-0b1d-4c55-9a7e-2f1e6d3c8b90",
  headline: "Take Route B to avoid Severe crosswinds on I-80.",
  summary: "Route B stays Low or Moderate all the way.",
  watch_outs: ["Severe wind near mile 125 around 4:38 AM MST on Route A."],
  model: "model-a",
};

describe("trip briefing schema", () => {
  it("accepts a briefing within the backend's length limits", () => {
    expect(tripBriefingSchema.safeParse(VALID).success).toBe(true);
    expect(tripBriefingSchema.safeParse({ ...VALID, watch_outs: [] }).success).toBe(true);
  });

  it("rejects empty, over-long or oversized briefings", () => {
    expect(tripBriefingSchema.safeParse({ ...VALID, headline: "" }).success).toBe(false);
    expect(tripBriefingSchema.safeParse({ ...VALID, summary: "x".repeat(701) }).success).toBe(
      false,
    );
    expect(
      tripBriefingSchema.safeParse({ ...VALID, watch_outs: ["a", "b", "c", "d", "e"] }).success,
    ).toBe(false);
  });
});
