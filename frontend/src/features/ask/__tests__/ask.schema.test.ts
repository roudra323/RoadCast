import { describe, expect, it } from "vitest";
import { tripAnswerSchema } from "@/features/ask/ask.schema";

const VALID = {
  analysis_id: "7f3c9a2e-0b1d-4c55-9a7e-2f1e6d3c8b90",
  covered: true,
  answer: "The strongest wind is near mile 125.",
  model: "model-a",
};

describe("trip answer schema", () => {
  it("accepts an answer within the backend's limits", () => {
    expect(tripAnswerSchema.safeParse(VALID).success).toBe(true);
  });

  it("rejects empty or over-long answers", () => {
    expect(tripAnswerSchema.safeParse({ ...VALID, answer: "" }).success).toBe(false);
    expect(tripAnswerSchema.safeParse({ ...VALID, answer: "x".repeat(601) }).success).toBe(false);
  });
});
