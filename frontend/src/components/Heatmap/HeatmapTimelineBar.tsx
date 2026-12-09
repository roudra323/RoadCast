import PauseRoundedIcon from "@mui/icons-material/PauseRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import { Button, IconButton, Paper, Slider, Stack, Typography } from "@mui/material";
import type { PlaybackSpeed } from "@/hooks/usePlayback";
import { touchTargetSx } from "@/theme/touchTargets";
import { formatUtcInTimeZone } from "@/utils/formatTime";
import { HEATMAP_LAST_HOUR_INDEX } from "@/utils/routeComparison";

export interface HeatmapTimelineBarProps {
  readonly hourIndex: number;
  readonly isPlaying: boolean;
  readonly playbackSpeed: PlaybackSpeed;
  readonly baseUtcIso: string;
  readonly originTz: string;
  readonly disabled: boolean;
  /** Slider hours for the selected route's departure and arrival (null when off the 0–48h axis). */
  readonly departHour: number | null;
  readonly arriveHour: number | null;
  readonly onHourChange: (nextHour: number) => void;
  readonly onTogglePlay: () => void;
  readonly onToggleSpeed: () => void;
}

/** Slider marks for departure and arrival; arrival is left off when it falls past +48h. */
function buildMarks(departHour: number | null, arriveHour: number | null) {
  const marks: { value: number; label: string }[] = [];
  if (departHour !== null) marks.push({ value: departHour, label: "Depart" });
  if (arriveHour !== null && arriveHour <= HEATMAP_LAST_HOUR_INDEX) {
    marks.push({ value: arriveHour, label: "Arrive" });
  }
  return marks;
}

/** Floating 0–48h corridor forecast scrubber with play/pause, speed, and trip milestones. */
export function HeatmapTimelineBar(props: HeatmapTimelineBarProps) {
  const { hourIndex, isPlaying, playbackSpeed, baseUtcIso, originTz, disabled } = props;
  // The map shades the nearest forecast hour (backend wind uses nearest-hour matching too).
  const wholeHour = Math.round(hourIndex);
  const sliderUtcIso = new Date(Date.parse(baseUtcIso) + wholeHour * 3_600_000).toISOString();

  return (
    <Paper sx={{ px: 2, pt: 1, pb: 0.5, boxShadow: 2 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        <IconButton
          size="small"
          color="primary"
          onClick={props.onTogglePlay}
          disabled={disabled}
          aria-label={
            isPlaying ? "Pause trip playback" : "Play the trip, then the forecast to +48h"
          }
          sx={touchTargetSx}
        >
          {isPlaying ? (
            <PauseRoundedIcon fontSize="small" />
          ) : (
            <PlayArrowRoundedIcon fontSize="small" />
          )}
        </IconButton>
        <Typography variant="subtitle2" sx={{ minWidth: 40 }}>
          +{wholeHour}h
        </Typography>
        <Typography variant="caption" noWrap sx={{ color: "text.secondary", flexGrow: 1 }}>
          {formatUtcInTimeZone(sliderUtcIso, originTz)} · origin time
        </Typography>
        <Button
          size="small"
          variant="outlined"
          disabled={disabled}
          onClick={props.onToggleSpeed}
          aria-label={`Playback speed ${playbackSpeed}x`}
          sx={{ minWidth: 40, py: 0, px: 1, ...touchTargetSx }}
        >
          {playbackSpeed}×
        </Button>
      </Stack>
      <Slider
        size="small"
        min={0}
        max={HEATMAP_LAST_HOUR_INDEX}
        step={1}
        value={hourIndex}
        disabled={disabled}
        marks={buildMarks(props.departHour, props.arriveHour)}
        onChange={(_event, value) => typeof value === "number" && props.onHourChange(value)}
        aria-label="Forecast hour, 0 to 48 hours after the first forecast hour"
        sx={{
          mx: 1,
          width: "calc(100% - 16px)",
          "& .MuiSlider-markLabel": { fontSize: "0.65rem", top: 22 },
          "& .MuiSlider-thumb": { transition: isPlaying ? "none" : undefined },
          "& .MuiSlider-track": { transition: isPlaying ? "none" : undefined },
          mb: 1,
        }}
      />
    </Paper>
  );
}
