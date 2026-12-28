import { apiClient } from "@/lib/axios";
import { tripAnswerSchema, type TripAnswer } from "./ask.schema";

/** Ask one question about an analysis the backend already ran. */
export async function fetchTripAnswer(
  analysisId: string,
  question: string,
  signal?: AbortSignal,
): Promise<TripAnswer> {
  const requestConfig = signal ? { signal } : {};
  const { data } = await apiClient.post(
    "/api/routes/ask",
    { analysis_id: analysisId, question },
    requestConfig,
  );
  return tripAnswerSchema.parse(data);
}
