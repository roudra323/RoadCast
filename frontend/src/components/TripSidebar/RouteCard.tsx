import { Box, CardActionArea, Chip, Stack, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { HazardChips } from "@/components/TripSidebar/HazardChips";
import { RouteRiskBar } from "@/components/TripSidebar/RouteRiskBar";
import { RouteWarningNote } from "@/components/TripSidebar/RouteWarningNote";
import type { EvaluatedRoute, RiskLevel } from "@/features/routes/routes.schema";
import { formatMiles, formatSignedMiles } from "@/utils/formatDistance";
import {
  formatDurationSeconds,
  formatSignedDurationSeconds,
  formatUtcInTimeZone,
} from "@/utils/formatTime";
import {
  type FastestRouteDelta,
  getRouteShortName,
  getRouteViaDescription,
} from "@/utils/routeComparison";
import { buildRouteWarning } from "@/utils/routeWarning";

export interface RouteCardProps {
  readonly route: EvaluatedRoute;
  readonly destinationTz: string;
  readonly delta: FastestRouteDelta | undefined;
  readonly hosApplied: boolean;
  readonly recommendationReason: string | null;
  readonly isSelected: boolean;
  readonly onSelect: (routeId: string) => void;
  readonly onFocusHazard: (routeId: string, level: RiskLevel) => void;
}

/** Small chip with the time and distance difference from the fastest route, or "Fastest". */
function DeltaChip({ delta }: { readonly delta: FastestRouteDelta | undefined }) {
  if (!delta) {
    return null;
  }
  const label = delta.isFastest
    ? "Fastest"
    : `${formatSignedDurationSeconds(delta.deltaTravelSec)} · ${formatSignedMiles(delta.deltaMiles)} vs fastest`;
  return (
    <Chip size="small" variant="outlined" label={label} sx={{ height: 22, fontSize: "0.7rem" }} />
  );
}

/**
 * One ranked corridor as a row in the planner: name, time and distance (selectable), risk
 * breakdown and hazards. The selected row adds a plain-language warning; #1 explains its win.
 */
export function RouteCard(props: RouteCardProps) {
  const { route, delta, isSelected } = props;
  const shortName = getRouteShortName(route.label);
  const via = getRouteViaDescription(route.label);
  const warning = isSelected ? buildRouteWarning(route) : null;

  return (
    <Box
      sx={(theme) => ({
        overflow: "hidden",
        borderRadius: "12px",
        border: 1,
        // A full border and a light tint mark the selection; no one-sided accent bar.
        borderColor: isSelected ? "primary.main" : "transparent",
        bgcolor: isSelected ? alpha(theme.palette.primary.main, 0.04) : "transparent",
        transition: "border-color 150ms ease-out, background-color 150ms ease-out",
      })}
    >
      <CardActionArea
        onClick={() => props.onSelect(route.id)}
        aria-pressed={isSelected}
        sx={{
          px: 1.5,
          pt: 1.25,
          pb: 0.75,
          // Inset ring: the row clips overflow, and the default wash is too faint to see.
          "&.Mui-focusVisible": { outline: 2, outlineColor: "primary.main", outlineOffset: -3 },
        }}
      >
        <Stack spacing={0.25}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <Typography variant="subtitle1" noWrap sx={{ fontWeight: 600, flexGrow: 1 }}>
              {via || shortName}
            </Typography>
            {route.is_recommended ? (
              <Chip size="small" color="primary" label="Recommended" sx={{ height: 22 }} />
            ) : (
              <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 600 }}>
                #{route.rank}
              </Typography>
            )}
          </Stack>
          <Typography variant="body2">
            <Box component="span" sx={{ fontWeight: 700, color: "primary.main" }}>
              {formatDurationSeconds(route.travel_time_sec)}
            </Box>{" "}
            <Box component="span" sx={{ color: "text.secondary" }}>
              ({formatMiles(route.distance_miles)}) · {via ? `${shortName} · ` : ""}arrives{" "}
              {formatUtcInTimeZone(route.arrival_utc, props.destinationTz)}
            </Box>
          </Typography>
          <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.5, pt: 0.5 }}>
            <DeltaChip delta={delta} />
            {route.is_detour_fallback ? (
              <Chip size="small" variant="outlined" label="Via detour" sx={{ height: 22 }} />
            ) : null}
            {props.hosApplied ? (
              <Chip size="small" variant="outlined" label="HOS breaks" sx={{ height: 22 }} />
            ) : null}
          </Stack>
        </Stack>
      </CardActionArea>

      <Stack spacing={1} sx={{ px: 1.5, pb: 1.25 }}>
        <RouteRiskBar metrics={route.metrics} distanceMiles={route.distance_miles} />
        <HazardChips
          metrics={route.metrics}
          routeName={shortName}
          onFocusHazard={(level) => props.onFocusHazard(route.id, level)}
        />
        {warning ? <RouteWarningNote warning={warning} /> : null}
        {route.is_recommended && props.recommendationReason ? (
          <Typography variant="caption" sx={{ color: "text.secondary", lineHeight: 1.45 }}>
            <Box component="span" sx={{ fontWeight: 600, color: "text.primary" }}>
              Why #1:{" "}
            </Box>
            {props.recommendationReason}
          </Typography>
        ) : null}
      </Stack>
    </Box>
  );
}
