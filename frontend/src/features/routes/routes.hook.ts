import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { analyzeRoutes } from "./routes.api";
import type { AnalyzeRouteRequest } from "./routes.schema";

export const routeKeys = {
  analyze: (params: AnalyzeRouteRequest | null) => ["routes", "analyze", params] as const,
};

/** Route analysis for the submitted trip; keeps the previous results on screen while a new trip loads. */
export function useRouteAnalysisQuery(submittedParams: AnalyzeRouteRequest | null) {
  return useQuery({
    queryKey: routeKeys.analyze(submittedParams),
    queryFn: ({ signal }) => {
      if (!submittedParams) {
        throw new Error("Route analysis query invoked without submitted parameters.");
      }
      return analyzeRoutes(submittedParams, signal);
    },
    enabled: submittedParams !== null,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
}
