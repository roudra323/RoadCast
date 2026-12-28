import { z } from "zod";

/** Answer returned by POST /api/routes/ask; plain text only, never HTML. */
export const tripAnswerSchema = z.object({
  analysis_id: z.string(),
  covered: z.boolean(),
  answer: z.string().min(1).max(600),
  model: z.string(),
});

export type TripAnswer = z.infer<typeof tripAnswerSchema>;
