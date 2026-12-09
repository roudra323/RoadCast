import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { Box, Chip, IconButton, Paper, Stack, Typography } from "@mui/material";
import { CheckpointRiskStrip } from "@/components/Map/CheckpointRiskStrip";
import type { Checkpoint, HeatmapPayload } from "@/features/routes/routes.schema";
import { buildReadingRows } from "@/utils/checkpointReadings";
import { readableTextOn } from "@/utils/colorContrast";
import { formatMileMarker } from "@/utils/formatDistance";
import { formatDurationSeconds, formatUtcInTimeZone } from "@/utils/formatTime";
import { getRiskLabelColor } from "@/utils/mapLayers";
import { clampHourIndex } from "@/utils/routeComparison";
import { buildCheckpointRiskStrip, checkpointEtaHour } from "@/utils/routeRiskTimeline";

export interface CheckpointDetailCardProps {
  readonly checkpoint: Checkpoint;
  /** Regional forecast for the hour strip; null hides the strip. */
  readonly heatmap: HeatmapPayload | null;
  readonly onClose: () => void;
}

/** Forecast hour of the checkpoint ETA, or null when it is off the 0–48h axis. */
function etaForecastHour(checkpoint: Checkpoint, heatmap: HeatmapPayload): number | null {
  const hour = checkpointEtaHour(checkpoint, heatmap.base_utc);
  return hour !== null && clampHourIndex(hour) === hour ? hour : null;
}

/** Docked detail for a clicked checkpoint: ETA, readings, why its tier, and risk around arrival. */
export function CheckpointDetailCard({ checkpoint, heatmap, onClose }: CheckpointDetailCardProps) {
  const riskColor = getRiskLabelColor(checkpoint.risk_level);
  const etaHour = heatmap?.status === "ok" ? etaForecastHour(checkpoint, heatmap) : null;
  const strip =
    heatmap && etaHour !== null ? buildCheckpointRiskStrip(heatmap, checkpoint, etaHour) : [];
  const mile = formatMileMarker(checkpoint.mile_marker);

  return (
    <Paper
      component="section"
      aria-label={`Checkpoint at mile ${mile}`}
      sx={{ width: 300, p: 1.5, boxShadow: 4 }}
    >
      <Stack spacing={1.25}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "flex-start" }}>
          <Stack spacing={0.25} sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="subtitle2">Mile {mile}</Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              ETA {formatUtcInTimeZone(checkpoint.eta_utc, checkpoint.local_tz)} · +
              {formatDurationSeconds(checkpoint.elapsed_sec)}
            </Typography>
          </Stack>
          <Chip
            size="small"
            label={checkpoint.risk_label ?? "No Forecast"}
            sx={{ bgcolor: riskColor, color: readableTextOn(riskColor), fontWeight: 700 }}
          />
          <IconButton size="small" onClick={onClose} aria-label="Close checkpoint details">
            <CloseRoundedIcon fontSize="small" />
          </IconButton>
        </Stack>

        {checkpoint.weather ? (
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 0.75 }}>
            {buildReadingRows(checkpoint.weather).map((row) => (
              <Box
                key={row.label}
                sx={{ px: 1, py: 0.75, borderRadius: 1, bgcolor: "action.hover" }}
              >
                <Typography variant="caption" component="p" sx={{ color: "text.secondary" }}>
                  {row.label}
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  {row.value}
                </Typography>
              </Box>
            ))}
          </Box>
        ) : (
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            Hourly forecast unavailable beyond the current horizon.
          </Typography>
        )}

        {checkpoint.trigger_reason && checkpoint.risk_level !== 1 ? (
          <Typography variant="caption" sx={{ lineHeight: 1.45 }}>
            <Box component="span" sx={{ fontWeight: 700 }}>
              Why {checkpoint.risk_label}:{" "}
            </Box>
            {checkpoint.trigger_reason}
          </Typography>
        ) : null}

        {etaHour !== null ? <CheckpointRiskStrip strip={strip} etaHour={etaHour} /> : null}

        {checkpoint.stale ? (
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            Cached forecast: the weather service was briefly unavailable.
          </Typography>
        ) : null}
      </Stack>
    </Paper>
  );
}
