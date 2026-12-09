import {
  Box,
  CardActionArea,
  cardActionAreaClasses,
  Chip,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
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
import { CARD_SHADOWS } from "@/theme/theme";
import { buildRouteWarning } from "@/utils/routeWarning";

export interface RouteCardProps {
  readonly route: EvaluatedRoute;
  readonly destinationTz: string;
  readonly delta: FastestRouteDelta | undefined;
  readonly hosApplied: boolean;
  readonly recommendationReason: string | null;
  /** Decimals for the average risk, chosen across all cards (see pickAvgRiskDecimals). */
  readonly avgRiskDecimals: number;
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
    <Paper
      component="article"
      aria-label={`${via || shortName} route`}
      sx={(theme) => ({
        overflow: "hidden",
        borderRadius: "12px",
        // Selection: brand border plus a 1px ring (no layout shift), a light tint and more lift.
        // Unselected cards keep the theme's Paper border, shared with the rest of the panel.
        ...(isSelected && { borderColor: "primary.main" }),
        bgcolor: isSelected ? alpha(theme.palette.primary.main, 0.04) : "background.paper",
        boxShadow: isSelected
          ? `0 0 0 1px ${theme.palette.primary.main}, ${CARD_SHADOWS.raised}`
          : CARD_SHADOWS.rest,
        transition:
          "border-color 150ms ease-out, background-color 150ms ease-out, box-shadow 150ms ease-out",
        // Hover lift only where a pointer can hover, so taps don't leave a card stuck raised.
        "@media (hover: hover)": isSelected
          ? {}
          : {
              "&:hover": {
                borderColor: alpha(theme.palette.primary.main, 0.35),
                boxShadow: CARD_SHADOWS.raised,
              },
            },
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
          // The whole card lifts on hover; a grey wash over only its top half looked broken.
          [`&:hover .${cardActionAreaClasses.focusHighlight}`]: { opacity: 0 },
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
        <RouteRiskBar
          metrics={route.metrics}
          distanceMiles={route.distance_miles}
          avgRiskDecimals={props.avgRiskDecimals}
        />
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
    </Paper>
  );
}
