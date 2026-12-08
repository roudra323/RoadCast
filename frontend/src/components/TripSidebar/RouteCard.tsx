import { Box, CardActionArea, Chip, Paper, Stack, Typography } from "@mui/material";
import { HazardChips } from "@/components/TripSidebar/HazardChips";
import { RouteRiskBar } from "@/components/TripSidebar/RouteRiskBar";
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

/** One ranked corridor: identity + travel summary (selectable), risk breakdown, hazards, reason. */
export function RouteCard(props: RouteCardProps) {
  const { route, delta, isSelected } = props;
  const shortName = getRouteShortName(route.label);
  const via = getRouteViaDescription(route.label);

  return (
    <Paper
      sx={{
        overflow: "hidden",
        borderWidth: isSelected ? 2 : 1,
        borderColor: isSelected ? "primary.main" : "divider",
        transition: "border-color 120ms ease",
      }}
    >
      <CardActionArea
        onClick={() => props.onSelect(route.id)}
        aria-pressed={isSelected}
        sx={{ px: 1.75, pt: 1.5, pb: 1 }}
      >
        <Stack spacing={0.5}>
          <Stack
            direction="row"
            spacing={1}
            sx={{ justifyContent: "space-between", alignItems: "center" }}
          >
            <Typography variant="subtitle2" noWrap>
              {shortName}{" "}
              <Typography component="span" variant="caption" sx={{ color: "text.secondary" }}>
                {via}
              </Typography>
            </Typography>
            <Chip
              size="small"
              color={route.is_recommended ? "primary" : "default"}
              variant={route.is_recommended ? "filled" : "outlined"}
              label={route.is_recommended ? "#1 Recommended" : `#${route.rank}`}
            />
          </Stack>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {formatDurationSeconds(route.travel_time_sec)} · {formatMiles(route.distance_miles)}
          </Typography>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            Arrives {formatUtcInTimeZone(route.arrival_utc, props.destinationTz)}
          </Typography>
          <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.5, pt: 0.25 }}>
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

      <Stack spacing={1} sx={{ px: 1.75, pb: 1.5 }}>
        <RouteRiskBar metrics={route.metrics} distanceMiles={route.distance_miles} />
        <HazardChips
          metrics={route.metrics}
          routeName={shortName}
          onFocusHazard={(level) => props.onFocusHazard(route.id, level)}
        />
        {route.is_recommended && props.recommendationReason ? (
          <Box
            sx={{
              p: 1,
              borderRadius: 1,
              bgcolor: "background.default",
              border: 1,
              borderColor: "divider",
            }}
          >
            <Typography variant="caption" sx={{ fontWeight: 600 }}>
              Why #1:{" "}
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              {props.recommendationReason}
            </Typography>
          </Box>
        ) : null}
      </Stack>
    </Paper>
  );
}
