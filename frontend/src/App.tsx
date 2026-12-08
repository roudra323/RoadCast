import LocalShippingIcon from "@mui/icons-material/LocalShipping";
import MenuIcon from "@mui/icons-material/Menu";
import { Box, Drawer, Fab, Stack, Typography, useMediaQuery, useTheme } from "@mui/material";
import { useEffect, useState } from "react";
import { HeatmapTimelineBar } from "@/components/Heatmap/HeatmapTimelineBar";
import { MapCanvas } from "@/components/Map/MapCanvas";
import { AdvisoryBanner } from "@/components/TripSidebar/AdvisoryBanner";
import { RiskLegend } from "@/components/TripSidebar/RiskLegend";
import { RouteSummaryList } from "@/components/TripSidebar/RouteSummaryList";
import { TripForm } from "@/components/TripSidebar/TripForm";
import { useRouteAnalysisQuery } from "@/features/routes/routes.hook";
import type { AnalyzeRouteRequest } from "@/features/routes/routes.schema";
import { ApiError } from "@/lib/axios";
import type { HeatmapMetric } from "@/utils/heatmapGeoJson";

const SIDEBAR_WIDTH_PX = 400;

export function App() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("md"));

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [submittedParams, setSubmittedParams] = useState<AnalyzeRouteRequest | null>(null);
  const [userSelectedRouteId, setUserSelectedRouteId] = useState<string | null>(null);
  const [hourIndex, setHourIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [heatmapMetric, setHeatmapMetric] = useState<HeatmapMetric>("risk");

  const routeQuery = useRouteAnalysisQuery(submittedParams);
  const response = routeQuery.data ?? null;
  const routes = response?.routes ?? [];

  const activeRouteId =
    userSelectedRouteId && routes.some((route) => route.id === userSelectedRouteId)
      ? userSelectedRouteId
      : (response?.meta.recommended_route_id ?? routes[0]?.id ?? null);

  useEffect(() => {
    if (!isPlaying) {
      return;
    }
    const timerId = window.setInterval(() => {
      setHourIndex((prev) => (prev >= 48 ? 0 : prev + 1));
    }, 350);
    return () => window.clearInterval(timerId);
  }, [isPlaying]);

  const errorMessage =
    routeQuery.error instanceof ApiError
      ? routeQuery.error.message
      : routeQuery.error instanceof Error
        ? routeQuery.error.message
        : null;

  const handleSubmitTrip = (payload: AnalyzeRouteRequest) => {
    setIsPlaying(false);
    setHourIndex(0);
    setUserSelectedRouteId(null);
    setSubmittedParams(payload);
    if (isMobile) {
      setMobileDrawerOpen(false);
    }
  };

  const sidebarContent = (
    <Box
      sx={{
        width: SIDEBAR_WIDTH_PX,
        maxWidth: "100vw",
        height: "100%",
        overflowY: "auto",
        p: 2,
        bgcolor: "background.paper",
        borderRight: { md: 1 },
        borderColor: { md: "divider" },
      }}
    >
      <Stack spacing={2}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <LocalShippingIcon color="primary" />
          <Box>
            <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
              RoadCast
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Weather-Aware Commercial Truck Routing
            </Typography>
          </Box>
        </Stack>

        <TripForm isSubmitting={routeQuery.isFetching} onSubmitTrip={handleSubmitTrip} />

        <AdvisoryBanner
          demoStormActive={Boolean(submittedParams?.demo_storm_mode)}
          delayRecommended={Boolean(response?.meta.delay_recommended)}
          routeNotice={response?.meta.route_notice ?? null}
          errorMessage={errorMessage}
        />

        <RiskLegend />

        <RouteSummaryList
          routes={routes}
          destinationTz={response?.meta.destination_tz ?? "UTC"}
          recommendationReason={response?.meta.recommendation_reason ?? null}
          selectedRouteId={activeRouteId}
          isLoading={routeQuery.isPending && submittedParams !== null}
          onSelectRoute={setUserSelectedRouteId}
        />
      </Stack>
    </Box>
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
          {sidebarContent}
        </Drawer>
      ) : (
        sidebarContent
      )}

      <Box component="main" sx={{ position: "relative", flexGrow: 1, height: "100%" }}>
        {isMobile ? (
          <Fab
            size="small"
            color="primary"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open trip planner sidebar"
            sx={{ position: "absolute", top: 12, left: 12, zIndex: 10 }}
          >
            <MenuIcon />
          </Fab>
        ) : null}

        <MapCanvas
          routes={routes}
          selectedRouteId={activeRouteId}
          heatmap={response?.heatmap ?? null}
          departureUtcIso={response?.meta.departure_utc ?? null}
          hourIndex={hourIndex}
          heatmapMetric={heatmapMetric}
        />

        <HeatmapTimelineBar
          hourIndex={hourIndex}
          isPlaying={isPlaying}
          metric={heatmapMetric}
          baseUtcIso={response?.heatmap.base_utc ?? null}
          originTz={response?.meta.origin_tz ?? "America/Los_Angeles"}
          disabled={!response || response.heatmap.status !== "ok"}
          onHourChange={setHourIndex}
          onTogglePlay={() => setIsPlaying((prev) => !prev)}
          onMetricChange={setHeatmapMetric}
        />
      </Box>
    </Box>
  );
}
