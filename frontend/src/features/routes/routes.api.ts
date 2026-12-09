import { apiClient } from "@/lib/axios";
import {
  analyzeRouteResponseSchema,
  type AnalyzeRouteRequest,
  type AnalyzeRouteResponse,
} from "./routes.schema";

/** Request ranked, weather-scored truck routes for a trip and validate the response. */
export async function analyzeRoutes(
  payload: AnalyzeRouteRequest,
  signal?: AbortSignal,
): Promise<AnalyzeRouteResponse> {
  const requestConfig = signal ? { signal } : {};
  const { data } = await apiClient.post("/api/routes/analyze", payload, requestConfig);
  return analyzeRouteResponseSchema.parse(data);
}
