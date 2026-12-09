import { Box, Chip, Divider, Stack, styled, Typography } from "@mui/material";
import { Popup } from "react-map-gl/maplibre";
import type { Checkpoint } from "@/features/routes/routes.schema";
import { formatMileMarker } from "@/utils/formatDistance";
import { formatDurationSeconds, formatUtcInTimeZone } from "@/utils/formatTime";
import { getCheckpointEdgeOffsetPx } from "@/utils/checkpointPaint";
import { getRiskLabelColor } from "@/utils/mapLayers";
import { readableTextOn } from "@/utils/colorContrast";

export interface CheckpointPopupProps {
  readonly checkpoint: Checkpoint;
  /** Pinned popups (clicked or focused from a hazard chip) show a close button. */
  readonly isPinned: boolean;
  readonly onClose: () => void;
}

/** Gap between the popup tip and the dot's outer edge. */
const TIP_GAP_PX = 2;

/** MapLibre's default content box has uneven padding and a square corner; match the app's cards. */
const StyledPopup = styled(Popup)(({ theme }) => ({
  "& .maplibregl-popup-content": {
    padding: theme.spacing(1.25, 1.5),
    borderRadius: theme.shape.borderRadius,
    boxShadow: theme.shadows[3],
  },
  "& .maplibregl-popup-close-button": {
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: theme.shape.borderRadius,
    fontSize: 18,
    color: theme.palette.text.secondary,
  },
}));

interface ReadingRow {
  readonly label: string;
  readonly value: string;
}

/** Label/value rows for a checkpoint's wind, gusts, rain and snow readings. */
function buildReadingRows(weather: NonNullable<Checkpoint["weather"]>): readonly ReadingRow[] {
  return [
    { label: "Sustained wind", value: `${weather.wind_mph.toFixed(1)} mph` },
    { label: "Gusts", value: `${weather.wind_gusts_mph.toFixed(1)} mph` },
    { label: "Rain + showers", value: `${weather.rain_in_hr.toFixed(2)} in/h` },
    { label: "Snow", value: `${weather.snow_in_hr.toFixed(2)} in/h` },
  ];
}

/** Checkpoint detail anchored so its tip touches the dot: ETA, weather readings, backend trigger. */
export function CheckpointPopup({ checkpoint, isPinned, onClose }: CheckpointPopupProps) {
  const weather = checkpoint.weather;

  return (
    <StyledPopup
      longitude={checkpoint.lon}
      latitude={checkpoint.lat}
      offset={getCheckpointEdgeOffsetPx(checkpoint.risk_level) + TIP_GAP_PX}
      closeButton={isPinned}
      closeOnClick={false}
      maxWidth="none"
      onClose={onClose}
    >
      <Box sx={{ minWidth: 240 }}>
        <Stack spacing={0.75}>
          <Stack
            direction="row"
            spacing={0.75}
            sx={{ justifyContent: "space-between", alignItems: "center", pr: isPinned ? 3.5 : 0 }}
          >
            <Typography variant="subtitle2">
              Mile {formatMileMarker(checkpoint.mile_marker)}
            </Typography>
            <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
              {checkpoint.stale ? <Chip size="small" variant="outlined" label="Cached" /> : null}
              <Chip
                size="small"
                label={checkpoint.risk_label ?? "No Forecast"}
                sx={{
                  bgcolor: getRiskLabelColor(checkpoint.risk_level),
                  color: readableTextOn(getRiskLabelColor(checkpoint.risk_level)),
                  fontWeight: 700,
                }}
              />
            </Stack>
          </Stack>

          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            ETA {formatUtcInTimeZone(checkpoint.eta_utc, checkpoint.local_tz)} · +
            {formatDurationSeconds(checkpoint.elapsed_sec)}
          </Typography>

          <Divider />

          {weather ? (
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "auto 1fr",
                columnGap: 1.5,
                rowGap: 0.25,
              }}
            >
              {buildReadingRows(weather).map((row) => (
                <Box key={row.label} sx={{ display: "contents" }}>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    {row.label}
                  </Typography>
                  <Typography variant="caption" sx={{ fontWeight: 600, textAlign: "right" }}>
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
            <Typography variant="caption" sx={{ fontWeight: 600 }}>
              Why: {checkpoint.trigger_reason}
            </Typography>
          ) : null}
        </Stack>
      </Box>
    </StyledPopup>
  );
}
