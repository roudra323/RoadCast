import { Box, CardActionArea, Chip, Paper, Skeleton, Stack, Typography } from "@mui/material";
import type { EvaluatedRoute } from "@/features/routes/routes.schema";
import { formatDurationSeconds, formatUtcInTimeZone } from "@/utils/formatTime";

export interface RouteSummaryListProps {
  readonly routes: readonly EvaluatedRoute[];
  readonly destinationTz: string;
  readonly recommendationReason: string | null;
  readonly selectedRouteId: string | null;
  readonly isLoading: boolean;
  readonly onSelectRoute: (routeId: string) => void;
}

export function RouteSummaryList({
  routes,
  destinationTz,
  recommendationReason,
  selectedRouteId,
  isLoading,
  onSelectRoute,
}: RouteSummaryListProps) {
  if (isLoading && routes.length === 0) {
    return (
      <Stack spacing={1.5} aria-label="Loading route options">
        {[1, 2, 3].map((slot) => (
          <Skeleton key={slot} variant="rounded" height={110} />
        ))}
      </Stack>
    );
  }

  if (routes.length === 0) {
    return (
      <Paper sx={{ p: 2, bgcolor: "background.default" }}>
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
          Enter origin, destination, departure time, and cargo load weight to compare weather-ranked
          truck corridors.
        </Typography>
      </Paper>
    );
  }

  return (
    <Stack spacing={1.5}>
      {routes.map((route) => {
        const isSelected = route.id === selectedRouteId;
        return (
          <Paper
            key={route.id}
            sx={{
              overflow: "hidden",
              borderWidth: isSelected ? 2 : 1,
              borderColor: isSelected ? "primary.main" : "divider",
            }}
          >
            <CardActionArea onClick={() => onSelectRoute(route.id)} sx={{ p: 1.75 }}>
              <Stack spacing={1}>
                <Stack
                  direction="row"
                  sx={{ justifyContent: "space-between", alignItems: "center" }}
                >
                  <Typography variant="subtitle2">{route.label}</Typography>
                  {route.is_recommended ? (
                    <Chip size="small" color="primary" label="#1 Recommended" />
                  ) : (
                    <Chip size="small" variant="outlined" label={`Rank #${route.rank}`} />
                  )}
                </Stack>

                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  {route.distance_miles.toFixed(1)} mi ·{" "}
                  {formatDurationSeconds(route.travel_time_sec)} · Arrives{" "}
                  {formatUtcInTimeZone(route.arrival_utc, destinationTz)}
                </Typography>

                {route.is_recommended && recommendationReason ? (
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
                      Why Route #1 Won:{" "}
                    </Typography>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>
                      {recommendationReason}
                    </Typography>
                  </Box>
                ) : null}
              </Stack>
            </CardActionArea>
          </Paper>
        );
      })}
    </Stack>
  );
}
