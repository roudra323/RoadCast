import { Box, Stack, Tooltip, Typography } from "@mui/material";
import type { RouteMetrics } from "@/features/routes/routes.schema";
import { AvgRiskInfo } from "@/components/TripSidebar/AvgRiskInfo";
import { formatMiles } from "@/utils/formatDistance";
import { buildRiskMileageSegments } from "@/utils/riskMileage";

export interface RouteRiskBarProps {
  readonly metrics: RouteMetrics;
  readonly distanceMiles: number;
  readonly avgRiskDecimals: number;
}

/** Proportional risk-mileage bar with the backend's average risk and any forecast gap. */
export function RouteRiskBar({ metrics, distanceMiles, avgRiskDecimals }: RouteRiskBarProps) {
  const segments = buildRiskMileageSegments(metrics, distanceMiles);
  // Spelled out in text too, so the breakdown never depends on colour or hover alone.
  const breakdown = segments.map((seg) => `${seg.label} ${formatMiles(seg.miles)}`).join(" · ");

  return (
    <Stack spacing={0.5}>
      <Box
        role="img"
        aria-label={`Distance by weather risk: ${breakdown}`}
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

      <Typography variant="caption" aria-hidden sx={{ color: "text.secondary" }}>
        {breakdown}
      </Typography>

      <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
        <AvgRiskInfo avgRisk={metrics.avg_risk} decimals={avgRiskDecimals} />
        {metrics.forecast_coverage_pct < 99.5 ? (
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            · Forecast covers {metrics.forecast_coverage_pct.toFixed(0)}%
          </Typography>
        ) : null}
      </Stack>
    </Stack>
  );
}
