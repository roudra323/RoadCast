import { useQuery } from "@tanstack/react-query";
import { fetchTripAnswer } from "./ask.api";

/** Under the "routes" key so a failure shows inside the card instead of as a toast. */
export const askKeys = {
  answer: (analysisId: string, question: string | null) =>
    ["routes", "ask", analysisId, question] as const,
};

/**
 * Answer to the submitted question; null means nothing was asked yet. Asking the same question
 * again reuses the answer. No retries, because the backend already tried every AI provider.
 */
export function useTripAnswerQuery(analysisId: string, question: string | null) {
  return useQuery({
    queryKey: askKeys.answer(analysisId, question),
    queryFn: ({ signal }) => {
      if (question === null) {
        throw new Error("Trip answer query invoked without a question.");
      }
      return fetchTripAnswer(analysisId, question, signal);
    },
    enabled: question !== null,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}
