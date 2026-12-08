import { Box, Stack, Tooltip, Typography } from "@mui/material";
import type { RouteMetrics } from "@/features/routes/routes.schema";
import { buildRiskMileageSegments } from "@/utils/riskMileage";

export interface RouteRiskBarProps {
  readonly metrics: RouteMetrics;
  readonly distanceMiles: number;
}

const AVG_RISK_HELP =
  "Distance-weighted average of checkpoint risk tiers on forecast-covered miles (1 = Low, 5 = No Travel).";

/** Proportional risk-mileage bar with the backend's average risk and any forecast gap. */
export function RouteRiskBar({ metrics, distanceMiles }: RouteRiskBarProps) {
  const segments = buildRiskMileageSegments(metrics, distanceMiles);

  return (
    <Stack spacing={0.5}>
      <Box
        role="img"
        aria-label="Route distance breakdown by weather risk level"
        sx={{
          display: "flex",
          width: "100%",
          height: 8,
          borderRadius: 99,
          overflow: "hidden",
          bgcolor: "divider",
        }}
      >
        {segments.map((seg) => (
          <Tooltip
            key={seg.key}
            title={`${seg.label}: ${seg.miles.toFixed(0)} mi (${seg.pct.toFixed(0)}%)`}
          >
            <Box sx={{ width: `${seg.pct}%`, minWidth: 3, bgcolor: seg.color }} />
          </Tooltip>
        ))}
      </Box>

      <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
        <Tooltip title={AVG_RISK_HELP}>
          <Typography variant="caption" sx={{ color: "text.secondary", cursor: "help" }}>
            {metrics.avg_risk !== null
              ? `Avg risk ${metrics.avg_risk.toFixed(2)} / 5`
              : "No forecast coverage"}
          </Typography>
        </Tooltip>
        {metrics.forecast_coverage_pct < 99.5 ? (
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            · Forecast covers {metrics.forecast_coverage_pct.toFixed(0)}%
          </Typography>
        ) : null}
      </Stack>
    </Stack>
  );
}
