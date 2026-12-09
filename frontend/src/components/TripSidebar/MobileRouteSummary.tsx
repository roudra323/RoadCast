import { ButtonBase, Paper, Stack, Typography } from "@mui/material";
import type { EvaluatedRoute } from "@/features/routes/routes.schema";
import { formatMiles } from "@/utils/formatDistance";
import { formatDurationSeconds, formatUtcInTimeZone } from "@/utils/formatTime";
import { getRouteShortName } from "@/utils/routeComparison";
import { listHazardMileage } from "@/utils/riskMileage";
import { getRiskLabelColor } from "@/utils/mapLayers";

export interface MobileRouteSummaryProps {
  readonly route: EvaluatedRoute;
  readonly isRecommended: boolean;
  readonly destinationTz: string;
  readonly onOpenDetails: () => void;
}

/** Phone-only recap of the selected route, stacked directly above the timeline bar. */
export function MobileRouteSummary(props: MobileRouteSummaryProps) {
  const { route, isRecommended } = props;
  const worstHazard = listHazardMileage(route.metrics)[0];
  const status = isRecommended ? "Recommended" : `Ranked #${route.rank}`;
  return (
    <Paper sx={{ boxShadow: 2 }}>
      <ButtonBase
        onClick={props.onOpenDetails}
        aria-label={`${getRouteShortName(route.label)}, ${status}. Open route details`}
        sx={{
          width: "100%",
          minHeight: 48,
          justifyContent: "flex-start",
          textAlign: "left",
          px: 1.5,
          py: 0.75,
          borderRadius: "inherit",
        }}
      >
        <Stack spacing={0} sx={{ minWidth: 0 }}>
          <Typography variant="subtitle2" noWrap>
            {getRouteShortName(route.label)} · {status} ·{" "}
            {formatDurationSeconds(route.travel_time_sec)}
          </Typography>
          <Typography variant="caption" noWrap sx={{ color: "text.secondary" }}>
            Arrives {formatUtcInTimeZone(route.arrival_utc, props.destinationTz)} ·{" "}
            <Typography
              component="span"
              variant="caption"
              sx={{
                color: worstHazard ? getRiskLabelColor(worstHazard.level) : "inherit",
                fontWeight: worstHazard ? 700 : 400,
              }}
            >
              {worstHazard
                ? `${worstHazard.label} ${formatMiles(worstHazard.miles)}`
                : formatMiles(route.distance_miles)}
            </Typography>
          </Typography>
        </Stack>
      </ButtonBase>
    </Paper>
  );
}
