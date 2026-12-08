import LayersIcon from "@mui/icons-material/Layers";
import LayersClearIcon from "@mui/icons-material/LayersClear";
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
import type { HeatmapMetric } from "@/utils/heatmapGeoJson";
import { HEATMAP_LEGEND_STOPS } from "@/utils/heatmapPaint";

export type BasemapStyleMode = "clean" | "detailed";

export interface MapLayerControlProps {
  readonly metric: HeatmapMetric;
  readonly showWeather: boolean;
  readonly basemapStyle: BasemapStyleMode;
  readonly disabled: boolean;
  readonly onMetricChange: (nextMetric: HeatmapMetric) => void;
  readonly onToggleWeather: () => void;
  readonly onBasemapChange: (nextStyle: BasemapStyleMode) => void;
}

const METRIC_OPTIONS: readonly { readonly value: HeatmapMetric; readonly label: string }[] = [
  { value: "risk", label: "Risk" },
  { value: "wind", label: "Wind" },
  { value: "rain", label: "Rain" },
  { value: "snow", label: "Snow" },
];

const BASEMAP_OPTIONS: readonly { readonly value: BasemapStyleMode; readonly label: string }[] = [
  { value: "clean", label: "Clean" },
  { value: "detailed", label: "Streets" },
];

function LegendRow({ metric }: { readonly metric: HeatmapMetric }) {
  return (
    <Stack spacing={0.25}>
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
      <Typography variant="caption" sx={{ fontSize: "0.65rem", color: "text.disabled" }}>
        Shading: regional forecast at slider hour (calm areas unshaded). Dots: along-route ETA.
      </Typography>
    </Stack>
  );
}

/** Upper-right weather layer, overlay visibility, and basemap controls with an adaptive legend. */
export function MapLayerControl(props: MapLayerControlProps) {
  const { metric, showWeather, basemapStyle, disabled } = props;
  const theme = useTheme();
  const isCompact = useMediaQuery(theme.breakpoints.down("sm"));
  const [isExpanded, setIsExpanded] = useState(false);
  const panelOpen = !isCompact || isExpanded;

  return (
    <Paper
      aria-label="Map weather layer controls"
      sx={{
        position: "absolute",
        top: 12,
        right: 52,
        zIndex: 10,
        px: 1.25,
        py: 0.75,
        maxWidth: { xs: 260, sm: 420 },
      }}
    >
      {isCompact ? (
        <Button
          size="small"
          startIcon={<LayersIcon fontSize="small" />}
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          sx={{ py: 0 }}
        >
          {METRIC_OPTIONS.find((opt) => opt.value === metric)?.label ?? "Layers"}
        </Button>
      ) : null}
      <Collapse in={panelOpen} unmountOnExit={isCompact}>
        <Stack spacing={0.75} sx={{ pt: isCompact ? 0.75 : 0 }}>
          <Stack
            direction="row"
            spacing={0.75}
            sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.75 }}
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
                  sx={{ py: 0.25, px: 1, fontSize: "0.72rem" }}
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
                >
                  {showWeather ? (
                    <LayersIcon fontSize="small" />
                  ) : (
                    <LayersClearIcon fontSize="small" />
                  )}
                </IconButton>
              </span>
            </Tooltip>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={basemapStyle}
              onChange={(_event, next: BasemapStyleMode | null) =>
                next !== null && props.onBasemapChange(next)
              }
              aria-label="Basemap style"
            >
              {BASEMAP_OPTIONS.map((opt) => (
                <ToggleButton
                  key={opt.value}
                  value={opt.value}
                  sx={{ py: 0.25, px: 0.9, fontSize: "0.72rem" }}
                >
                  {opt.label}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Stack>
          {disabled ? null : <LegendRow metric={metric} />}
        </Stack>
      </Collapse>
    </Paper>
  );
}
