import { useQuery } from "@tanstack/react-query";
import { fetchTripBriefing } from "./briefing.api";

/** Under the "routes" key so a failure stays silent (no toast); the card simply hides. */
export const briefingKeys = {
  detail: (analysisId: string | null) => ["routes", "briefing", analysisId] as const,
};

/**
 * AI briefing for one analysis. The backend caches it per analysis_id, so it is never stale here;
 * no retries, because the backend has already tried every model and project before failing.
 */
export function useTripBriefingQuery(analysisId: string | null) {
  return useQuery({
    queryKey: briefingKeys.detail(analysisId),
    queryFn: ({ signal }) => {
      if (!analysisId) {
        throw new Error("Trip briefing query invoked without an analysis_id.");
      }
      return fetchTripBriefing(analysisId, signal);
    },
    enabled: analysisId !== null,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}
