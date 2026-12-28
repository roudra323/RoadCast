import { hashKey } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import type { RouteFitRequest } from "@/components/Map/useMapCamera";
import type { CheckpointFocusRequest } from "@/components/Map/useMapInteraction";
import { useRouteAnalysisQuery } from "@/features/routes/routes.hook";
import type { AnalyzeRouteRequest, RiskLevel } from "@/features/routes/routes.schema";
import { usePlayback } from "@/hooks/usePlayback";
import { describeError } from "@/utils/errorPresentation";
import { buildPlaybackWindow } from "@/utils/playbackMath";
import {
  clampHourIndex,
  findFirstCheckpointAtLevel,
  hourIndexForUtc,
} from "@/utils/routeComparison";

/**
 * Trip state shared by the sidebar, map and timeline: the submitted trip, its analysis query,
 * the selected route, hazard focus and playback. Handlers are stable so the memoized sidebar
 * does not re-render on every playback frame.
 *
 * @param onShowMap Called when an action should reveal the map (closes the mobile drawer).
 */
export function useTripController(onShowMap: () => void) {
  const [submittedParams, setSubmittedParams] = useState<AnalyzeRouteRequest | null>(null);
  const [userSelectedRouteId, setUserSelectedRouteId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<CheckpointFocusRequest | null>(null);
  const [fitRequest, setFitRequest] = useState<RouteFitRequest | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(true);

  const routeQuery = useRouteAnalysisQuery(submittedParams);
  const response = routeQuery.data ?? null;
  const routes = useMemo(() => response?.routes ?? [], [response]);
  const selectedRoute =
    routes.find((route) => route.id === userSelectedRouteId) ??
    routes.find((route) => route.id === response?.meta.recommended_route_id) ??
    routes[0] ??
    null;
  const baseUtcIso = response?.heatmap.base_utc ?? null;
  const departHour =
    baseUtcIso && response ? hourIndexForUtc(response.meta.departure_utc, baseUtcIso) : null;
  const arriveHour =
    baseUtcIso && selectedRoute ? hourIndexForUtc(selectedRoute.arrival_utc, baseUtcIso) : null;
  const playback = usePlayback(buildPlaybackWindow(departHour));
  const { stopAt } = playback;

  const { refetch, isError, isStale } = routeQuery;
  const retryAnalysis = useCallback(() => {
    void refetch();
  }, [refetch]);
  const routeError = routeQuery.error;
  const error = useMemo(() => (routeError ? describeError(routeError) : null), [routeError]);

  const submitTrip = useCallback(
    (payload: AnalyzeRouteRequest) => {
      stopAt(0);
      setUserSelectedRouteId(null);
      setFocusRequest(null);
      setSubmittedParams(payload);
      // An unchanged trip keeps the same query, so a failed or old result needs an explicit rerun.
      const isSameTrip = hashKey([payload]) === hashKey([submittedParams]);
      if (isSameTrip && (isError || isStale)) void refetch();
      setIsFormOpen(false);
      onShowMap();
    },
    [stopAt, onShowMap, submittedParams, isError, isStale, refetch],
  );

  /** Route card or map tag: select it and frame the whole route. */
  const selectRoute = useCallback(
    (routeId: string) => {
      setUserSelectedRouteId(routeId);
      setFitRequest((prev) => ({ routeId, nonce: (prev?.nonce ?? 0) + 1 }));
      onShowMap();
    },
    [onShowMap],
  );

  const focusHazard = useCallback(
    (routeId: string, level: RiskLevel) => {
      const route = routes.find((candidate) => candidate.id === routeId);
      const checkpoint = route ? findFirstCheckpointAtLevel(route, level) : null;
      if (!checkpoint || !baseUtcIso) return;
      setUserSelectedRouteId(routeId);
      // Exact ETA keeps the truck on the checkpoint; the map shades the nearest forecast hour.
      stopAt(clampHourIndex(hourIndexForUtc(checkpoint.eta_utc, baseUtcIso) ?? 0));
      setFocusRequest({
        routeId,
        index: checkpoint.index,
        lon: checkpoint.lon,
        lat: checkpoint.lat,
      });
      onShowMap();
    },
    [routes, baseUtcIso, stopAt, onShowMap],
  );

  return {
    submittedParams,
    routeQuery,
    response,
    routes,
    selectedRoute,
    baseUtcIso,
    departHour,
    arriveHour,
    playback,
    focusRequest,
    fitRequest,
    error,
    // Reopen the form after a failed analysis so the user can correct the trip right away.
    isFormOpen: isFormOpen || isError,
    setIsFormOpen,
    submitTrip,
    selectRoute,
    focusHazard,
    retryAnalysis,
  };
}
