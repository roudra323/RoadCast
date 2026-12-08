import { z } from "zod";
import {
  departureLocalSchema,
  intervalMilesSchema,
  locationPointSchema,
  MAX_LOAD_WEIGHT_LB,
} from "@/features/routes/routes.schema";
import { checkDepartureLocal, isSamePlace } from "@/utils/tripConstraints";

/**
 * Trip form validation. Fields start empty (no prefilled trip), so the input type allows
 * `null` weight and blank strings while the output is exactly an `AnalyzeRouteRequest`.
 */
export const tripFormSchema = z
  .object({
    origin: locationPointSchema,
    destination: locationPointSchema,
    departure_local: z
      .string()
      .min(1, "Pick a departure date and time.")
      .pipe(departureLocalSchema),
    // `null` is the untouched field; the pipe turns it into a friendly "required" message.
    load_weight_lb: z
      .number()
      .nullable()
      .pipe(
        z
          .number({
            required_error: "Enter the cargo load weight.",
            invalid_type_error: "Enter the cargo load weight.",
          })
          .int("Use whole pounds.")
          .min(0, "Weight can't be negative.")
          .max(MAX_LOAD_WEIGHT_LB, `Maximum is ${MAX_LOAD_WEIGHT_LB.toLocaleString("en-US")} lb.`),
      ),
    interval_miles: intervalMilesSchema,
    apply_hos_breaks: z.boolean(),
    demo_storm_mode: z.boolean(),
  })
  .superRefine((trip, ctx) => {
    if (trip.origin.timezone) {
      const departureIssue = checkDepartureLocal(trip.departure_local, trip.origin.timezone);
      if (departureIssue) {
        ctx.addIssue({ code: "custom", path: ["departure_local"], message: departureIssue });
      }
    }
    if (isSamePlace(trip.origin, trip.destination)) {
      ctx.addIssue({
        code: "custom",
        path: ["destination", "label"],
        message: "Destination must be different from the origin.",
      });
    }
  });

export type TripFormValues = z.input<typeof tripFormSchema>;

export const EMPTY_TRIP_FORM: TripFormValues = {
  origin: { lat: 0, lon: 0, label: "" },
  destination: { lat: 0, lon: 0, label: "" },
  departure_local: "",
  load_weight_lb: null,
  interval_miles: 25,
  apply_hos_breaks: false,
  demo_storm_mode: false,
};
