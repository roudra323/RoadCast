import { apiClient } from "@/lib/axios";
import { tripBriefingSchema, type TripBriefing } from "./briefing.schema";

/** Ask the backend to narrate an analysis it already ran; only the analysis_id is sent. */
export async function fetchTripBriefing(
  analysisId: string,
  signal?: AbortSignal,
): Promise<TripBriefing> {
  const requestConfig = signal ? { signal } : {};
  const { data } = await apiClient.post(
    "/api/routes/briefing",
    { analysis_id: analysisId },
    requestConfig,
  );
  return tripBriefingSchema.parse(data);
}
