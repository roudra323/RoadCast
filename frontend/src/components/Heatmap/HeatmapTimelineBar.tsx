import PauseIcon from "@mui/icons-material/Pause";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import {
  IconButton,
  Paper,
  Slider,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { formatUtcInTimeZone } from "@/utils/formatTime";
import type { HeatmapMetric } from "@/utils/heatmapGeoJson";

export interface HeatmapTimelineBarProps {
  readonly hourIndex: number;
  readonly isPlaying: boolean;
  readonly metric: HeatmapMetric;
  readonly baseUtcIso: string | null;
  readonly originTz: string;
  readonly disabled: boolean;
  readonly onHourChange: (nextHour: number) => void;
  readonly onTogglePlay: () => void;
  readonly onMetricChange: (nextMetric: HeatmapMetric) => void;
}

const METRIC_OPTIONS: readonly { readonly value: HeatmapMetric; readonly label: string }[] = [
  { value: "risk", label: "Combined Risk" },
  { value: "wind", label: "Wind" },
  { value: "rain", label: "Rain" },
  { value: "snow", label: "Snow" },
];

export function HeatmapTimelineBar({
  hourIndex,
  isPlaying,
  metric,
  baseUtcIso,
  originTz,
  disabled,
  onHourChange,
  onTogglePlay,
  onMetricChange,
}: HeatmapTimelineBarProps) {
  const sliderUtcIso = baseUtcIso
    ? new Date(Date.parse(baseUtcIso) + hourIndex * 3600 * 1000).toISOString()
    : null;

  return (
    <Paper
      sx={{
        position: "absolute",
        bottom: 16,
        left: "50%",
        transform: "translateX(-50%)",
        width: { xs: "calc(100% - 24px)", sm: 620 },
        maxWidth: "calc(100% - 24px)",
        px: 2,
        py: 1.25,
        zIndex: 10,
        bgcolor: "rgba(255, 255, 255, 0.96)",
        backdropFilter: "blur(8px)",
      }}
    >
      <Stack spacing={1}>
        <Stack
          direction="row"
          sx={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 1 }}
        >
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <IconButton
              size="small"
              color="primary"
              onClick={onTogglePlay}
              disabled={disabled}
              aria-label={isPlaying ? "Pause forecast playback" : "Play 48-hour forecast"}
            >
              {isPlaying ? <PauseIcon fontSize="small" /> : <PlayArrowIcon fontSize="small" />}
            </IconButton>
            <Typography variant="subtitle2">+{hourIndex}h Corridor Forecast</Typography>
            {sliderUtcIso ? (
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                · {formatUtcInTimeZone(sliderUtcIso, originTz)} (Origin)
              </Typography>
            ) : null}
          </Stack>

          <ToggleButtonGroup
            exclusive
            size="small"
            value={metric}
            disabled={disabled}
            onChange={(_event, nextMetric: HeatmapMetric | null) => {
              if (nextMetric !== null) {
                onMetricChange(nextMetric);
              }
            }}
            aria-label="Corridor weather metric"
          >
            {METRIC_OPTIONS.map((opt) => (
              <ToggleButton key={opt.value} value={opt.value} sx={{ py: 0.25, px: 1 }}>
                <Typography variant="caption" sx={{ fontWeight: 600 }}>
                  {opt.label}
                </Typography>
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </Stack>

        <Slider
          size="small"
          min={0}
          max={48}
          step={1}
          value={hourIndex}
          disabled={disabled}
          onChange={(_event, value) => {
            if (typeof value === "number") {
              onHourChange(value);
            }
          }}
          aria-label="0 to 48 hour corridor weather forecast slider"
        />
      </Stack>
    </Paper>
  );
}
