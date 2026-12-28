import MenuRoundedIcon from "@mui/icons-material/MenuRounded";
import { Box, Drawer, Fab, useMediaQuery, useTheme } from "@mui/material";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { HeatmapTimelineBar } from "@/components/Heatmap/HeatmapTimelineBar";
import { MapCanvas } from "@/components/Map/MapCanvas";
import { MapLoadingOverlay } from "@/components/Map/MapLoadingOverlay";
import { MobileRouteSummary } from "@/components/TripSidebar/MobileRouteSummary";
import { createPanelHost, PanelSlot } from "@/components/PersistentPanel";
import { TripSidebarPanel } from "@/components/TripSidebar/TripSidebarPanel";
import { useTripController } from "@/hooks/useTripController";
import { PANEL_INSET_PX, PANEL_OCCUPIED_PX } from "@/theme/layout";
import type { HeatmapMetric } from "@/utils/heatmapGeoJson";
import { clampHourIndex } from "@/utils/routeComparison";
import type { PickedPlace } from "@/utils/tripConstraints";

interface PickedPlaces {
  readonly origin: PickedPlace | null;
  readonly destination: PickedPlace | null;
}

const NO_PICKED_PLACES: PickedPlaces = { origin: null, destination: null };

/** Root layout: trip panel (drawer on mobile), full-screen map, and the timeline bar once results exist. */
export function App() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("md"));
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [panelHost] = useState(createPanelHost);
  const [heatmapMetric, setHeatmapMetric] = useState<HeatmapMetric>("risk");
  const [pickedPlaces, setPickedPlaces] = useState<PickedPlaces>(NO_PICKED_PLACES);
  const closeDrawer = useCallback(() => setMobileDrawerOpen(false), []);
  const handlePlaceChange = useCallback(
    (role: keyof PickedPlaces, place: PickedPlace | null) =>
      setPickedPlaces((prev) => ({ ...prev, [role]: place })),
    [],
  );
  const trip = useTripController(closeDrawer);
  const { response, selectedRoute, baseUtcIso, playback, routeQuery } = trip;

  // On phones the error lives in the closed drawer, so a failed analysis has to open it.
  useEffect(() => {
    if (trip.error) setMobileDrawerOpen(true);
  }, [trip.error]);

  const sidebar = (
    <TripSidebarPanel
      submittedTrip={trip.submittedParams}
      response={response}
      selectedRouteId={selectedRoute?.id ?? null}
      isFetching={routeQuery.isFetching}
      isShowingPreviousResults={routeQuery.isPlaceholderData}
      error={trip.error}
      isFormOpen={trip.isFormOpen}
      onFormOpenChange={trip.setIsFormOpen}
      onSubmitTrip={trip.submitTrip}
      onPlaceChange={handlePlaceChange}
      onSelectRoute={trip.selectRoute}
      onFocusHazard={trip.focusHazard}
      onRetry={trip.retryAnalysis}
      onClose={isMobile ? closeDrawer : null}
    />
  );

  return (
    <>
      {createPortal(sidebar, panelHost)}
      <Box sx={{ position: "relative", width: "100vw", height: "100dvh", overflow: "hidden" }}>
        {isMobile ? (
          <Drawer
            anchor="left"
            open={mobileDrawerOpen}
            onClose={closeDrawer}
            ModalProps={{ keepMounted: true }}
            // Leave a strip of map visible so tapping outside the drawer can dismiss it.
            slotProps={{ paper: { sx: { width: "min(400px, calc(100vw - 56px))" } } }}
          >
            <PanelSlot host={panelHost} />
          </Drawer>
        ) : (
          // Desktop: the planner floats over a full-screen map instead of taking a column.
          <Box sx={{ position: "absolute", top: PANEL_INSET_PX, left: PANEL_INSET_PX, zIndex: 20 }}>
            <PanelSlot host={panelHost} />
          </Box>
        )}

        <Box component="main" sx={{ position: "absolute", inset: 0 }}>
          {isMobile ? (
            <Fab
              color="primary"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open trip planner"
              sx={{ position: "absolute", top: 12, left: 12, zIndex: 10, width: 48, height: 48 }}
            >
              <MenuRoundedIcon />
            </Fab>
          ) : null}

          <MapCanvas
            routes={trip.routes}
            selectedRouteId={selectedRoute?.id ?? null}
            heatmap={response?.heatmap ?? null}
            departureUtcIso={response?.meta.departure_utc ?? null}
            destinationTz={response?.meta.destination_tz ?? "UTC"}
            originLabel={trip.submittedParams?.origin.label ?? "Origin"}
            destinationLabel={trip.submittedParams?.destination.label ?? "Destination"}
            pickedOrigin={pickedPlaces.origin}
            pickedDestination={pickedPlaces.destination}
            hourIndex={playback.hourIndex}
            heatmapMetric={heatmapMetric}
            focusRequest={trip.focusRequest}
            fitRequest={trip.fitRequest}
            onSelectRoute={trip.selectRoute}
            onMetricChange={setHeatmapMetric}
          />

          <MapLoadingOverlay
            isFetching={routeQuery.isFetching}
            hasPreviousResults={response !== null}
          />

          {response && baseUtcIso ? (
            <Box
              sx={{
                position: "absolute",
                // Sits above the MapLibre attribution strip and, on desktop, right of the panel.
                bottom: { xs: 28, sm: 32 },
                left: { xs: 12, md: PANEL_OCCUPIED_PX + 16 },
                right: { xs: 12, md: 16 },
                zIndex: 10,
                display: "flex",
                justifyContent: "center",
                pointerEvents: "none",
              }}
            >
              <Box
                sx={{
                  width: "100%",
                  maxWidth: 520,
                  display: "flex",
                  flexDirection: "column",
                  gap: 1,
                  pointerEvents: "auto",
                }}
              >
                {isMobile && selectedRoute && !routeQuery.isFetching ? (
                  <MobileRouteSummary
                    route={selectedRoute}
                    isRecommended={selectedRoute.id === response.meta.recommended_route_id}
                    destinationTz={response.meta.destination_tz}
                    onOpenDetails={() => setMobileDrawerOpen(true)}
                  />
                ) : null}
                <HeatmapTimelineBar
                  hourIndex={playback.hourIndex}
                  isPlaying={playback.isPlaying}
                  playbackSpeed={playback.speed}
                  baseUtcIso={baseUtcIso}
                  originTz={response.meta.origin_tz}
                  disabled={response.heatmap.status !== "ok"}
                  departHour={trip.departHour === null ? null : clampHourIndex(trip.departHour)}
                  arriveHour={trip.arriveHour}
                  onHourChange={playback.seek}
                  onTogglePlay={playback.togglePlay}
                  onToggleSpeed={playback.toggleSpeed}
                />
              </Box>
            </Box>
          ) : null}
        </Box>
      </Box>
    </>
  );
}
