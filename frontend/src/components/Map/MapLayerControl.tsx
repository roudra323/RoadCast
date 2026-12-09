import LayersRoundedIcon from "@mui/icons-material/LayersRounded";
import VisibilityOffRoundedIcon from "@mui/icons-material/VisibilityOffRounded";
import VisibilityRoundedIcon from "@mui/icons-material/VisibilityRounded";
import {
  Box,
  Button,
  Collapse,
  IconButton,
  Paper,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { useState } from "react";
import { InfoTip } from "@/components/common/InfoTip";
import { LayerGuideCard } from "@/components/Map/LayerGuideCard";
import type { HeatmapMetric } from "@/utils/heatmapGeoJson";
import { HEATMAP_LEGEND_STOPS } from "@/utils/heatmapPaint";
import { touchTargetSx } from "@/theme/touchTargets";

export interface MapLayerControlProps {
  readonly metric: HeatmapMetric;
  readonly showWeather: boolean;
  readonly disabled: boolean;
  readonly onMetricChange: (nextMetric: HeatmapMetric) => void;
  readonly onToggleWeather: () => void;
}

const METRIC_OPTIONS: readonly { readonly value: HeatmapMetric; readonly label: string }[] = [
  { value: "risk", label: "Risk" },
  { value: "wind", label: "Wind" },
  { value: "rain", label: "Rain" },
  { value: "snow", label: "Snow" },
];

/** Colour key for the selected weather layer. */
function LegendRow({ metric }: { readonly metric: HeatmapMetric }) {
  return (
    <Stack
      direction="row"
      sx={{ alignItems: "center", flexWrap: "wrap", columnGap: 1, rowGap: 0.25 }}
    >
      {HEATMAP_LEGEND_STOPS[metric].map((stop) => (
        <Stack key={stop.label} direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
          <Box
            sx={{ width: 9, height: 9, borderRadius: 0.5, bgcolor: stop.color, flexShrink: 0 }}
          />
          <Typography variant="caption" sx={{ fontSize: "0.7rem", color: "text.secondary" }}>
            {stop.label}
          </Typography>
        </Stack>
      ))}
    </Stack>
  );
}

/** Frosted glass so the map stays faintly visible behind the bar. */
const GLASS_SX = {
  bgcolor: "rgba(255, 255, 255, 0.86)",
  backdropFilter: "blur(10px) saturate(1.4)",
  border: "1px solid rgba(226, 232, 240, 0.9)",
} as const;

/** Upper-right weather layer and overlay visibility controls with an adaptive legend. */
export function MapLayerControl(props: MapLayerControlProps) {
  const { metric, showWeather, disabled } = props;
  const theme = useTheme();
  const isCompact = useMediaQuery(theme.breakpoints.down("sm"));
  const [isExpanded, setIsExpanded] = useState(false);
  const panelOpen = !isCompact || isExpanded;

  return (
    <Paper
      aria-label="Map weather layer controls"
      sx={{ ...GLASS_SX, px: 1, py: 0.75, maxWidth: { xs: 260, sm: 420 } }}
    >
      {isCompact ? (
        <Button
          size="small"
          startIcon={<LayersRoundedIcon fontSize="small" />}
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          sx={{ py: 0, ...touchTargetSx }}
        >
          {METRIC_OPTIONS.find((opt) => opt.value === metric)?.label ?? "Layers"}
        </Button>
      ) : null}
      <Collapse in={panelOpen} unmountOnExit={isCompact}>
        <Stack spacing={0.75} sx={{ pt: isCompact ? 0.75 : 0 }}>
          <Stack
            direction="row"
            spacing={0.75}
            useFlexGap
            sx={{ alignItems: "center", flexWrap: "wrap" }}
          >
            <ToggleButtonGroup
              exclusive
              size="small"
              value={metric}
              disabled={disabled}
              onChange={(_event, next: HeatmapMetric | null) =>
                next !== null && props.onMetricChange(next)
              }
              aria-label="Corridor weather layer metric"
            >
              {METRIC_OPTIONS.map((opt) => (
                <ToggleButton
                  key={opt.value}
                  value={opt.value}
                  sx={{ py: 0.25, px: 1, fontSize: "0.72rem", ...touchTargetSx }}
                >
                  {opt.label}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
            <Tooltip title={showWeather ? "Hide weather overlay" : "Show weather overlay"}>
              <span>
                <IconButton
                  size="small"
                  color={showWeather ? "primary" : "default"}
                  disabled={disabled}
                  onClick={props.onToggleWeather}
                  aria-label={showWeather ? "Hide weather overlay" : "Show weather overlay"}
                  sx={touchTargetSx}
                >
                  {/* The eye shows the overlay's current state: open = visible, crossed = hidden. */}
                  {showWeather ? (
                    <VisibilityRoundedIcon fontSize="small" />
                  ) : (
                    <VisibilityOffRoundedIcon fontSize="small" />
                  )}
                </IconButton>
              </span>
            </Tooltip>
            {/* Flex wrapper centres the button on the row instead of a text baseline. */}
            <Box sx={{ display: "flex", alignItems: "center" }}>
              <InfoTip label="What these map layers mean" placement="bottom-end">
                <LayerGuideCard />
              </InfoTip>
            </Box>
          </Stack>
          {disabled ? (
            <Typography variant="caption" sx={{ fontSize: "0.72rem", color: "text.secondary" }}>
              Weather layers turn on after you analyze a trip.
            </Typography>
          ) : (
            <LegendRow metric={metric} />
          )}
        </Stack>
      </Collapse>
    </Paper>
  );
}
