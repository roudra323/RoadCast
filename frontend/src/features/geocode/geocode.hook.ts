import { useQuery } from "@tanstack/react-query";
import { fetchGeocodeMatches } from "./geocode.api";

export const geocodeKeys = {
  search: (query: string) => ["geocode", "search", query] as const,
};

/** Cached place search; only runs once the query has at least 3 characters. */
export function useGeocodeQuery(rawQuery: string) {
  const trimmedQuery = rawQuery.trim();
  return useQuery({
    queryKey: geocodeKeys.search(trimmedQuery),
    queryFn: ({ signal }) => fetchGeocodeMatches(trimmedQuery, signal),
    enabled: trimmedQuery.length >= 3,
    staleTime: 10 * 60 * 1000,
  });
}
