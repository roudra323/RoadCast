import { Box, CircularProgress, Stack, Typography } from "@mui/material";
import { RouteCard } from "@/components/TripSidebar/RouteCard";
import { RouteCardSkeleton } from "@/components/TripSidebar/RouteCardSkeleton";
import type { EvaluatedRoute, RiskLevel } from "@/features/routes/routes.schema";
import { pickAvgRiskDecimals } from "@/utils/avgRiskFormat";
import { getUtcInstantTzAbbreviation } from "@/utils/formatTime";
import { compareToFastestRoute } from "@/utils/routeComparison";

export interface RouteSummaryListProps {
  readonly routes: readonly EvaluatedRoute[];
  readonly originTz: string;
  readonly destinationTz: string;
  readonly departureUtcIso: string | null;
  readonly hosApplied: boolean;
  readonly recommendationReason: string | null;
  readonly selectedRouteId: string | null;
  readonly isInitialLoading: boolean;
  /** Previous results are shown while a new analysis is in flight. */
  readonly isUpdating: boolean;
  readonly onSelectRoute: (routeId: string) => void;
  readonly onFocusHazard: (routeId: string, level: RiskLevel) => void;
}

/** The backend returns at most three routes, so three placeholders hold the list's final height. */
const SKELETON_CARD_COUNT = 3;

/** Departure and arrival time-zone abbreviations, e.g. "MST" or "MST → PST". */
function buildTimezoneSummary(props: RouteSummaryListProps): string {
  const { departureUtcIso, originTz, destinationTz, routes } = props;
  const arrivalIso = routes[0]?.arrival_utc;
  if (!departureUtcIso || !arrivalIso) return "";
  const departTz = getUtcInstantTzAbbreviation(departureUtcIso, originTz);
  const arriveTz = getUtcInstantTzAbbreviation(arrivalIso, destinationTz);
  return departTz === arriveTz ? departTz : `${departTz} → ${arriveTz}`;
}

/** Ranked corridor cards under one trip-level header (count, timezone shift, refresh state). */
export function RouteSummaryList(props: RouteSummaryListProps) {
  const { routes, isInitialLoading, isUpdating, selectedRouteId } = props;

  if (isInitialLoading) {
    return (
      <Stack spacing={1.25} role="status" aria-label="Loading route options">
        {Array.from({ length: SKELETON_CARD_COUNT }, (_unused, slot) => (
          <RouteCardSkeleton key={slot} />
        ))}
      </Stack>
    );
  }

  if (routes.length === 0) {
    return (
      <Typography variant="body2" sx={{ color: "text.secondary", px: 0.5 }}>
        Up to three truck corridors will be ranked here by weather risk along their arrival times.
      </Typography>
    );
  }

  const deltas = compareToFastestRoute(routes);
  const timezoneSummary = buildTimezoneSummary(props);
  const avgRiskDecimals = pickAvgRiskDecimals(routes.map((route) => route.metrics.avg_risk));

  return (
    <Stack spacing={1.25}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", px: 0.5 }}>
        <Typography variant="subtitle2">
          {routes.length} {routes.length === 1 ? "route" : "routes"} ranked
        </Typography>
        {timezoneSummary ? (
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            · {timezoneSummary}
          </Typography>
        ) : null}
        <Box sx={{ flexGrow: 1 }} />
        {isUpdating ? (
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }} role="status">
            <CircularProgress size={12} />
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Updating…
            </Typography>
          </Stack>
        ) : null}
      </Stack>

      <Stack
        spacing={1.25}
        aria-busy={isUpdating}
        sx={{
          opacity: isUpdating ? 0.5 : 1,
          transition: "opacity 150ms ease",
          pointerEvents: isUpdating ? "none" : "auto",
        }}
      >
        {routes.map((route) => (
          <RouteCard
            key={route.id}
            route={route}
            destinationTz={props.destinationTz}
            delta={deltas.get(route.id)}
            hosApplied={props.hosApplied}
            recommendationReason={props.recommendationReason}
            avgRiskDecimals={avgRiskDecimals}
            isSelected={route.id === selectedRouteId}
            onSelect={props.onSelectRoute}
            onFocusHazard={props.onFocusHazard}
          />
        ))}
      </Stack>
    </Stack>
  );
}
