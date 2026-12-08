import { apiClient } from "@/lib/axios";
import { geocodeResponseSchema, type GeocodeMatch } from "./geocode.schema";

export async function fetchGeocodeMatches(
  query: string,
  signal?: AbortSignal,
): Promise<readonly GeocodeMatch[]> {
  const requestConfig = signal ? { params: { q: query }, signal } : { params: { q: query } };
  const { data } = await apiClient.get("/api/geocode", requestConfig);
  return geocodeResponseSchema.parse(data).results;
}
