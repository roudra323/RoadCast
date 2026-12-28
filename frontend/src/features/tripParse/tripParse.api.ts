import { apiClient } from "@/lib/axios";
import { tripDraftSchema, type TripDraft } from "./tripParse.schema";

/** Longer than the shared timeout: the backend may use its full AI budget, then look up places. */
const TRIP_PARSE_TIMEOUT_MS = 45_000;

/** Turn a typed trip description into form values for the user to check. */
export async function fetchTripDraft(text: string, signal?: AbortSignal): Promise<TripDraft> {
  const { data } = await apiClient.post(
    "/api/trips/parse",
    { text },
    { timeout: TRIP_PARSE_TIMEOUT_MS, ...(signal ? { signal } : {}) },
  );
  return tripDraftSchema.parse(data);
}
