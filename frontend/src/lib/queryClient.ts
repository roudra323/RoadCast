import { QueryCache, QueryClient } from "@tanstack/react-query";
import { showErrorToast } from "@/lib/errorToasts";
import { shouldRetryQuery } from "@/utils/errorPresentation";

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      // Route analysis can be retried from the toast; geocode retries happen as the user types.
      const isRouteAnalysis = query.queryKey[0] === "routes";
      showErrorToast(
        error,
        isRouteAnalysis
          ? () => {
              void query.fetch();
            }
          : undefined,
      );
    },
  }),
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: shouldRetryQuery,
    },
  },
});
