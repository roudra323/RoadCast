import { Box, CircularProgress, Divider, Skeleton, Stack, Typography } from "@mui/material";
import { RouteCard } from "@/components/TripSidebar/RouteCard";
import type { EvaluatedRoute, RiskLevel } from "@/features/routes/routes.schema";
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
      <Stack spacing={1.5} aria-label="Loading route options">
        {[1, 2, 3].map((slot) => (
          <Skeleton key={slot} variant="rounded" height={120} sx={{ borderRadius: "12px" }} />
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
        spacing={0.5}
        divider={<Divider flexItem sx={{ mx: 1.5 }} />}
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
            isSelected={route.id === selectedRouteId}
            onSelect={props.onSelectRoute}
            onFocusHazard={props.onFocusHazard}
          />
        ))}
      </Stack>
    </Stack>
  );
}
