import MenuIcon from "@mui/icons-material/Menu";
import { Box, Drawer, Fab, useMediaQuery, useTheme } from "@mui/material";
import { useState } from "react";
import { HeatmapTimelineBar } from "@/components/Heatmap/HeatmapTimelineBar";
import { MapCanvas } from "@/components/Map/MapCanvas";
import { MapLoadingOverlay } from "@/components/Map/MapLoadingOverlay";
import type { CheckpointFocusRequest } from "@/components/Map/useMapInteraction";
import { MobileRouteSummary } from "@/components/TripSidebar/MobileRouteSummary";
import { TripSidebarPanel } from "@/components/TripSidebar/TripSidebarPanel";
import { useRouteAnalysisQuery } from "@/features/routes/routes.hook";
import type { AnalyzeRouteRequest, RiskLevel } from "@/features/routes/routes.schema";
import { usePlayback } from "@/hooks/usePlayback";
import { describeError } from "@/utils/errorPresentation";
import type { HeatmapMetric } from "@/utils/heatmapGeoJson";
import {
  clampHourIndex,
  findFirstCheckpointAtLevel,
  hourIndexForUtc,
} from "@/utils/routeComparison";

export function App() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("md"));
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [submittedParams, setSubmittedParams] = useState<AnalyzeRouteRequest | null>(null);
  const [userSelectedRouteId, setUserSelectedRouteId] = useState<string | null>(null);
  const [heatmapMetric, setHeatmapMetric] = useState<HeatmapMetric>("risk");
  const [focusRequest, setFocusRequest] = useState<CheckpointFocusRequest | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(true);
  const playback = usePlayback();

  const routeQuery = useRouteAnalysisQuery(submittedParams);
  const response = routeQuery.data ?? null;
  const routes = response?.routes ?? [];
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

  const handleSubmitTrip = (payload: AnalyzeRouteRequest) => {
    playback.stopAt(0);
    setUserSelectedRouteId(null);
    setFocusRequest(null);
    setSubmittedParams(payload);
    setIsFormOpen(false);
    setMobileDrawerOpen(false);
  };

  const handleFocusHazard = (routeId: string, level: RiskLevel) => {
    const route = routes.find((candidate) => candidate.id === routeId);
    const checkpoint = route ? findFirstCheckpointAtLevel(route, level) : null;
    if (!checkpoint || !baseUtcIso) return;
    setUserSelectedRouteId(routeId);
    playback.stopAt(clampHourIndex(hourIndexForUtc(checkpoint.eta_utc, baseUtcIso) ?? 0));
    setFocusRequest((prev) => ({
      routeId,
      index: checkpoint.index,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
    setMobileDrawerOpen(false);
  };

  const sidebar = (
    <TripSidebarPanel
      submittedTrip={submittedParams}
      response={response}
      selectedRouteId={selectedRoute?.id ?? null}
      isFetching={routeQuery.isFetching}
      isShowingPreviousResults={routeQuery.isPlaceholderData}
      error={routeQuery.error ? describeError(routeQuery.error) : null}
      isFormOpen={isFormOpen || routeQuery.isError}
      onFormOpenChange={setIsFormOpen}
      onSubmitTrip={handleSubmitTrip}
      onSelectRoute={setUserSelectedRouteId}
      onFocusHazard={handleFocusHazard}
    />
  );

  return (
    <Box sx={{ display: "flex", width: "100vw", height: "100vh", overflow: "hidden" }}>
      {isMobile ? (
        <Drawer
          anchor="left"
          open={mobileDrawerOpen}
          onClose={() => setMobileDrawerOpen(false)}
          ModalProps={{ keepMounted: true }}
        >
          {sidebar}
        </Drawer>
      ) : (
        sidebar
      )}

      <Box component="main" sx={{ position: "relative", flexGrow: 1, height: "100%" }}>
        {isMobile ? (
          <Fab
            size="small"
            color="primary"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open trip planner"
            sx={{ position: "absolute", top: 12, left: 12, zIndex: 10 }}
          >
            <MenuIcon />
          </Fab>
        ) : null}

        <MapCanvas
          routes={routes}
          selectedRouteId={selectedRoute?.id ?? null}
          heatmap={response?.heatmap ?? null}
          departureUtcIso={response?.meta.departure_utc ?? null}
          destinationTz={response?.meta.destination_tz ?? "UTC"}
          originLabel={submittedParams?.origin.label ?? "Origin"}
          destinationLabel={submittedParams?.destination.label ?? "Destination"}
          hourIndex={playback.hourIndex}
          heatmapMetric={heatmapMetric}
          focusRequest={focusRequest}
          onSelectRoute={setUserSelectedRouteId}
          onMetricChange={setHeatmapMetric}
        />

        <MapLoadingOverlay
          isFetching={routeQuery.isFetching}
          hasPreviousResults={response !== null}
        />

        {isMobile && selectedRoute && !routeQuery.isFetching ? (
          <MobileRouteSummary
            route={selectedRoute}
            onOpenDetails={() => setMobileDrawerOpen(true)}
          />
        ) : null}

        {response && baseUtcIso ? (
          <HeatmapTimelineBar
            hourIndex={playback.hourIndex}
            isPlaying={playback.isPlaying}
            playbackSpeed={playback.speed}
            baseUtcIso={baseUtcIso}
            originTz={response.meta.origin_tz}
            disabled={response.heatmap.status !== "ok"}
            departHour={departHour === null ? null : clampHourIndex(departHour)}
            arriveHour={arriveHour}
            onHourChange={playback.seek}
            onTogglePlay={playback.togglePlay}
            onToggleSpeed={playback.toggleSpeed}
          />
        ) : null}
      </Box>
    </Box>
  );
}
