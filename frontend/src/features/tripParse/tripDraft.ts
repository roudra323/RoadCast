import { EMPTY_TRIP_FORM, type TripFormValues } from "@/features/routes/tripForm.schema";
import type { TripDraft } from "@/features/tripParse/tripParse.schema";

/** True when the text held at least one value the form can use. */
export function hasTripDraftValues(draft: TripDraft): boolean {
  return [
    draft.origin,
    draft.destination,
    draft.departure_local,
    draft.load_weight_lb,
    draft.interval_miles,
    draft.apply_hos_breaks,
  ].some((value) => value !== null);
}

/**
 * Form values for a typed trip. Places, departure and weight the text did not give become blank,
 * so an old value can never pass as part of the new trip. Option toggles keep their setting.
 */
export function applyTripDraft(draft: TripDraft, current: TripFormValues): TripFormValues {
  return {
    ...current,
    origin: draft.origin ?? EMPTY_TRIP_FORM.origin,
    destination: draft.destination ?? EMPTY_TRIP_FORM.destination,
    departure_local: draft.departure_local ?? EMPTY_TRIP_FORM.departure_local,
    load_weight_lb: draft.load_weight_lb,
    interval_miles: draft.interval_miles ?? current.interval_miles,
    apply_hos_breaks: draft.apply_hos_breaks ?? current.apply_hos_breaks,
  };
}
