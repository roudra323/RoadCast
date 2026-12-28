import { z } from "zod";
import { geocodeMatchSchema } from "@/features/geocode/geocode.schema";
import {
  departureLocalSchema,
  intervalMilesSchema,
  MAX_LOAD_WEIGHT_LB,
} from "@/features/routes/routes.schema";

/** Form values found in typed text by POST /api/trips/parse; null means not stated or unusable. */
export const tripDraftSchema = z.object({
  origin: geocodeMatchSchema.nullable(),
  destination: geocodeMatchSchema.nullable(),
  departure_local: departureLocalSchema.nullable(),
  load_weight_lb: z.number().int().min(0).max(MAX_LOAD_WEIGHT_LB).nullable(),
  interval_miles: intervalMilesSchema.nullable(),
  apply_hos_breaks: z.boolean().nullable(),
  notes: z.array(z.string().min(1)),
  model: z.string(),
});

export type TripDraft = z.infer<typeof tripDraftSchema>;
