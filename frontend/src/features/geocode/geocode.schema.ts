import { z } from "zod";

export const geocodeMatchSchema = z.object({
  label: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  timezone: z.string().min(1),
});

export const geocodeResponseSchema = z.object({
  results: z.array(geocodeMatchSchema),
});

export type GeocodeMatch = z.infer<typeof geocodeMatchSchema>;
export type GeocodeResponse = z.infer<typeof geocodeResponseSchema>;
