import { ButtonBase, Paper, Stack, Typography } from "@mui/material";
import type { EvaluatedRoute } from "@/features/routes/routes.schema";
import { formatMiles } from "@/utils/formatDistance";
import { formatDurationSeconds } from "@/utils/formatTime";
import { getRouteShortName } from "@/utils/routeComparison";
import { listHazardMileage } from "@/utils/riskMileage";

export interface MobileRouteSummaryProps {
  readonly route: EvaluatedRoute;
  readonly onOpenDetails: () => void;
}

/** Sits just above the floating timeline bar (≈12px inset + ≈90px bar height). */
const MOBILE_SUMMARY_BOTTOM_PX = 110;

/** Phone-only recap of the selected route so results are visible without opening the drawer. */
export function MobileRouteSummary({ route, onOpenDetails }: MobileRouteSummaryProps) {
  const worstHazard = listHazardMileage(route.metrics)[0];
  return (
    <Paper
      sx={{
        position: "absolute",
        bottom: MOBILE_SUMMARY_BOTTOM_PX,
        left: 12,
        right: 12,
        zIndex: 10,
        boxShadow: 2,
      }}
    >
      <ButtonBase
        onClick={onOpenDetails}
        aria-label={`Open details for ${getRouteShortName(route.label)}`}
        sx={{ width: "100%", justifyContent: "flex-start", textAlign: "left", px: 1.25, py: 0.75 }}
      >
        <Stack spacing={0} sx={{ minWidth: 0 }}>
          <Typography variant="subtitle2" noWrap>
            #{route.rank} {getRouteShortName(route.label)} ·{" "}
            {formatDurationSeconds(route.travel_time_sec)}
          </Typography>
          <Typography
            variant="caption"
            noWrap
            sx={{
              color: worstHazard?.color ?? "text.secondary",
              fontWeight: worstHazard ? 700 : 400,
            }}
          >
            {worstHazard
              ? `${worstHazard.label} · ${formatMiles(worstHazard.miles)}`
              : formatMiles(route.distance_miles)}
          </Typography>
        </Stack>
      </ButtonBase>
    </Paper>
  );
}
