import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { Box, Collapse, IconButton, Stack, Typography } from "@mui/material";
import { memo } from "react";
import { AdvisoryBanner } from "@/components/TripSidebar/AdvisoryBanner";
import { AnalysisErrorAlert } from "@/components/TripSidebar/AnalysisErrorAlert";
import { RouteSummaryList } from "@/components/TripSidebar/RouteSummaryList";
import { TripBriefingCard } from "@/components/TripSidebar/TripBriefingCard";
import { TripForm } from "@/components/TripSidebar/TripForm";
import { TripQuestionCard } from "@/components/TripSidebar/TripQuestionCard";
import { TripSummaryBar } from "@/components/TripSidebar/TripSummaryBar";
import type {
  AnalyzeRouteRequest,
  AnalyzeRouteResponse,
  RiskLevel,
} from "@/features/routes/routes.schema";
import { PANEL_INSET_PX, PANEL_WIDTH_PX } from "@/theme/layout";
import type { ErrorPresentation } from "@/utils/errorPresentation";
import type { PickedPlace } from "@/utils/tripConstraints";
import { hiddenScrollbarSx } from "@/theme/scrollbar";

/** Brand mark served from `public/`; the same file is the favicon. */
const BRAND_LOGO_SRC = "/roadcast-logo.svg";
const BRAND_LOGO_SIZE_PX = 36;

export interface TripSidebarPanelProps {
  readonly submittedTrip: AnalyzeRouteRequest | null;
  readonly response: AnalyzeRouteResponse | null;
  readonly selectedRouteId: string | null;
  readonly isFetching: boolean;
  readonly isShowingPreviousResults: boolean;
  readonly error: ErrorPresentation | null;
  readonly isFormOpen: boolean;
  readonly onFormOpenChange: (isOpen: boolean) => void;
  readonly onSubmitTrip: (payload: AnalyzeRouteRequest) => void;
  readonly onPlaceChange: (role: "origin" | "destination", place: PickedPlace | null) => void;
  readonly onSelectRoute: (routeId: string) => void;
  readonly onFocusHazard: (routeId: string, level: RiskLevel) => void;
  readonly onRetry: () => void;
  /** Mobile drawer only: closes the planner and returns to the map. */
  readonly onClose: (() => void) | null;
}

/**
 * Trip planner: brand header, form (collapsing to a recap), advisories, ranked routes. Floats
 * over the map on desktop and fills the drawer on mobile.
 * Memoized: it takes no playback props, so timeline frames never re-render it.
 */
export const TripSidebarPanel = memo(function TripSidebarPanel(props: TripSidebarPanelProps) {
  const { submittedTrip, response, isFetching } = props;
  const analysisId = props.isShowingPreviousResults ? null : (response?.meta.analysis_id ?? null);
  const showSummary = submittedTrip !== null && !props.isFormOpen;

  return (
    <Box
      component="aside"
      aria-label="Trip planner"
      sx={{
        width: { xs: "100%", md: PANEL_WIDTH_PX },
        height: { xs: "100%", md: "auto" },
        maxHeight: { md: `calc(100dvh - ${PANEL_INSET_PX * 2}px)` },
        overflowY: "auto",
        // Scrolls as before; the bar is hidden so it does not crowd the panel's rounded edge.
        ...hiddenScrollbarSx,
        p: 2,
        bgcolor: "background.paper",
        borderRadius: { md: "16px" },
        border: { md: 1 },
        borderColor: { md: "divider" },
        boxShadow: { md: "0 10px 30px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.08)" },
      }}
    >
      <Stack spacing={2}>
        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center" }}>
          {/* Decorative: the "RoadCast" heading beside it names the app. */}
          <Box
            component="img"
            src={BRAND_LOGO_SRC}
            alt=""
            sx={{ width: BRAND_LOGO_SIZE_PX, height: BRAND_LOGO_SIZE_PX, flexShrink: 0 }}
          />
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
              RoadCast
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Weather-aware commercial truck routing
            </Typography>
          </Box>
          {props.onClose ? (
            <IconButton onClick={props.onClose} aria-label="Close trip planner" sx={{ p: 1.5 }}>
              <CloseRoundedIcon />
            </IconButton>
          ) : null}
        </Stack>

        {props.error ? <AnalysisErrorAlert error={props.error} onRetry={props.onRetry} /> : null}

        {/* One stack item, so the collapsed form never leaves a doubled spacing gap. */}
        <Box>
          {showSummary ? (
            <TripSummaryBar trip={submittedTrip} onEdit={() => props.onFormOpenChange(true)} />
          ) : null}
          <Collapse in={!showSummary}>
            <TripForm
              initialTrip={submittedTrip}
              isSubmitting={isFetching}
              onSubmitTrip={props.onSubmitTrip}
              onPlaceChange={props.onPlaceChange}
            />
          </Collapse>
        </Box>

        <AdvisoryBanner
          demoStormActive={Boolean(submittedTrip?.demo_storm_mode)}
          delayRecommended={Boolean(response?.meta.delay_recommended)}
          staleWeatherUsed={Boolean(response?.meta.stale_weather_used)}
          heatmapUnavailable={response?.heatmap.status === "temporarily_unavailable"}
          routeNotice={response?.meta.route_notice ?? null}
        />

        <TripBriefingCard analysisId={analysisId} />
        {analysisId !== null ? <TripQuestionCard key={analysisId} analysisId={analysisId} /> : null}

        <RouteSummaryList
          routes={response?.routes ?? []}
          originTz={response?.meta.origin_tz ?? "UTC"}
          destinationTz={response?.meta.destination_tz ?? "UTC"}
          departureUtcIso={response?.meta.departure_utc ?? null}
          hosApplied={Boolean(response?.meta.hos_applied)}
          recommendationReason={response?.meta.recommendation_reason ?? null}
          selectedRouteId={props.selectedRouteId}
          isInitialLoading={isFetching && response === null}
          isUpdating={props.isShowingPreviousResults}
          onSelectRoute={props.onSelectRoute}
          onFocusHazard={props.onFocusHazard}
        />
      </Stack>
    </Box>
  );
});
