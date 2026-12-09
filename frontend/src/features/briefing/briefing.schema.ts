import { z } from "zod";

/** AI trip briefing returned by POST /api/routes/briefing; plain text only, never HTML. */
export const tripBriefingSchema = z.object({
  analysis_id: z.string(),
  headline: z.string().min(1).max(140),
  summary: z.string().min(1).max(700),
  watch_outs: z.array(z.string().min(1).max(200)).max(4),
  model: z.string(),
});

export type TripBriefing = z.infer<typeof tripBriefingSchema>;
