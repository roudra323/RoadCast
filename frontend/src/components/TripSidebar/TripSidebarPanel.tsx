import { Box, Collapse, Stack, Typography } from "@mui/material";
import { AdvisoryBanner } from "@/components/TripSidebar/AdvisoryBanner";
import { RouteSummaryList } from "@/components/TripSidebar/RouteSummaryList";
import { TripForm } from "@/components/TripSidebar/TripForm";
import { TripSummaryBar } from "@/components/TripSidebar/TripSummaryBar";
import type {
  AnalyzeRouteRequest,
  AnalyzeRouteResponse,
  RiskLevel,
} from "@/features/routes/routes.schema";
import type { ErrorPresentation } from "@/utils/errorPresentation";

export const SIDEBAR_WIDTH_PX = 400;
/** Brand mark served from `public/`; the same file is the favicon. */
const BRAND_LOGO_SRC = "/roadcast-logo.svg";
const BRAND_LOGO_SIZE_PX = 40;

export interface TripSidebarPanelProps {
  readonly submittedTrip: AnalyzeRouteRequest | null;
  readonly response: AnalyzeRouteResponse | null;
  readonly selectedRouteId: string | null;
  readonly isFetching: boolean;
  readonly isShowingPreviousResults: boolean;
  readonly error: ErrorPresentation | null;
  /** Lifted to App so the drawer/docked swap at the `md` breakpoint cannot reset it. */
  readonly isFormOpen: boolean;
  readonly onFormOpenChange: (isOpen: boolean) => void;
  readonly onSubmitTrip: (payload: AnalyzeRouteRequest) => void;
  readonly onSelectRoute: (routeId: string) => void;
  readonly onFocusHazard: (routeId: string, level: RiskLevel) => void;
}

/** Trip planner column: brand header, form (collapsing to a recap), advisories, ranked routes. */
export function TripSidebarPanel(props: TripSidebarPanelProps) {
  const { submittedTrip, response, isFetching } = props;
  const showSummary = submittedTrip !== null && !props.isFormOpen;

  return (
    <Box
      component="aside"
      aria-label="Trip planner"
      sx={{
        width: SIDEBAR_WIDTH_PX,
        maxWidth: "100vw",
        height: "100%",
        overflowY: "auto",
        p: 2,
        bgcolor: "background.default",
        borderRight: { md: 1 },
        borderColor: { md: "divider" },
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
          <Box>
            <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
              RoadCast
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Weather-aware commercial truck routing
            </Typography>
          </Box>
        </Stack>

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
            />
          </Collapse>
        </Box>

        <AdvisoryBanner
          demoStormActive={Boolean(submittedTrip?.demo_storm_mode)}
          delayRecommended={Boolean(response?.meta.delay_recommended)}
          staleWeatherUsed={Boolean(response?.meta.stale_weather_used)}
          heatmapUnavailable={response?.heatmap.status === "temporarily_unavailable"}
          routeNotice={response?.meta.route_notice ?? null}
          error={props.error}
        />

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
}
