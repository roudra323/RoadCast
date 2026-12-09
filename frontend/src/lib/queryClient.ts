import { QueryCache, QueryClient } from "@tanstack/react-query";
import { showErrorToast } from "@/lib/errorToasts";
import { shouldRetryQuery } from "@/utils/errorPresentation";

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (query.queryKey[0] !== "routes") {
        showErrorToast(error);
      }
    },
  }),
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: shouldRetryQuery,
    },
  },
});
