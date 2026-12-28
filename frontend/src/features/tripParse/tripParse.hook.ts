import { useMutation } from "@tanstack/react-query";
import { fetchTripDraft } from "./tripParse.api";

/** Reads a typed trip once per click; a mutation because the result is applied to the form. */
export function useTripDraftMutation() {
  return useMutation({ mutationFn: (text: string) => fetchTripDraft(text) });
}
