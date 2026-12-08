import { Box, Chip, Divider, Stack, Typography } from "@mui/material";
import type { Checkpoint } from "@/features/routes/routes.schema";
import { formatDurationSeconds, formatUtcInTimeZone } from "@/utils/formatTime";

export interface CheckpointPopupProps {
  readonly checkpoint: Checkpoint;
}

export function CheckpointPopup({ checkpoint }: CheckpointPopupProps) {
  const weather = checkpoint.weather;
  return (
    <Box sx={{ minWidth: 220, p: 0.5 }}>
      <Stack spacing={0.75}>
        <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
          <Typography variant="subtitle2">Mile {checkpoint.mile_marker.toFixed(1)}</Typography>
          <Chip
            size="small"
            label={checkpoint.risk_label ?? "No Forecast"}
            color={checkpoint.risk_level && checkpoint.risk_level >= 4 ? "error" : "default"}
          />
        </Stack>

        <Typography variant="caption" sx={{ color: "text.secondary" }}>
          ETA: {formatUtcInTimeZone(checkpoint.eta_utc, checkpoint.local_tz)} (+
          {formatDurationSeconds(checkpoint.elapsed_sec)})
        </Typography>

        <Divider />

        {weather ? (
          <Stack spacing={0.25}>
            <Typography variant="caption">
              Wind: {weather.wind_mph.toFixed(1)} mph (gusts {weather.wind_gusts_mph.toFixed(1)}{" "}
              mph)
            </Typography>
            <Typography variant="caption">
              Rain + Showers: {weather.rain_in_hr.toFixed(2)} in/hr · Snow:{" "}
              {weather.snow_in_hr.toFixed(2)} in/hr
            </Typography>
            {checkpoint.trigger_reason ? (
              <Typography variant="caption" sx={{ fontWeight: 600 }}>
                Trigger: {checkpoint.trigger_reason}
              </Typography>
            ) : null}
          </Stack>
        ) : (
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            Hourly forecast unavailable beyond current horizon.
          </Typography>
        )}
      </Stack>
    </Box>
  );
}
