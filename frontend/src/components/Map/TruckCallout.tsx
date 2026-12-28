import { Chip, Paper, Stack, Typography } from "@mui/material";
import { Marker } from "react-map-gl/maplibre";
import type { Checkpoint } from "@/features/routes/routes.schema";
import { formatMileMarker } from "@/utils/formatDistance";
import { formatDurationSeconds, formatUtcInTimeZone } from "@/utils/formatTime";
import { getRiskLabelColor } from "@/utils/mapLayers";
import type { TruckSnapshot } from "@/utils/truckInterpolation";
import { readableTextOn } from "@/utils/colorContrast";
import { quietMarkerWrapper } from "@/utils/markerA11y";

export interface TruckCalloutProps {
  readonly truck: TruckSnapshot;
  readonly arrivalUtcIso: string;
  readonly destinationTz: string;
}

/** Lifts the callout clear of the WebGL truck beneath it, whichever way the truck faces. */
const CALLOUT_OFFSET_PX: [number, number] = [0, -30];

/** One-line weather summary: wind always, rain and snow only when they are falling. */
function describeWeather(weather: Checkpoint["weather"]): string {
  if (!weather) {
    return "No forecast for this time";
  }
  const parts = [`Wind ${weather.wind_mph.toFixed(0)} mph`];
  if (weather.rain_in_hr >= 0.01) parts.push(`Rain ${weather.rain_in_hr.toFixed(2)} in/h`);
  if (weather.snow_in_hr >= 0.01) parts.push(`Snow ${weather.snow_in_hr.toFixed(2)} in/h`);
  return parts.join(" · ");
}

interface CalloutContent {
  readonly chipLabel: string;
  readonly chipColor: string;
  readonly title: string;
  readonly detail: string;
}

/** Chip, title and detail for the callout in its waiting, en-route or arrived state. */
function buildContent(truck: TruckSnapshot, arrivalUtcIso: string, destTz: string): CalloutContent {
  const { checkpoint } = truck;
  if (truck.status === "arrived") {
    return {
      chipLabel: "Arrived",
      chipColor: "primary.main",
      title: `Mile ${formatMileMarker(truck.mileMarker)}`,
      detail: formatUtcInTimeZone(arrivalUtcIso, destTz),
    };
  }
  const weatherLine = describeWeather(checkpoint.weather);
  if (truck.status === "waiting") {
    return {
      chipLabel: `Departs in ${formatDurationSeconds(-truck.secondsFromDeparture)}`,
      chipColor: getRiskLabelColor(null),
      title: "At origin",
      detail: weatherLine,
    };
  }
  return {
    chipLabel: checkpoint.risk_label ?? "No Forecast",
    chipColor: getRiskLabelColor(checkpoint.risk_level),
    title: `Mile ${formatMileMarker(truck.mileMarker)}`,
    detail: weatherLine,
  };
}

/** Compact status pill pinned above the WebGL truck: risk / waiting / arrived state. */
export function TruckCallout({ truck, arrivalUtcIso, destinationTz }: TruckCalloutProps) {
  const content = buildContent(truck, arrivalUtcIso, destinationTz);
  return (
    <Marker
      ref={(marker) => quietMarkerWrapper(marker, { decorative: true })}
      longitude={truck.lon}
      latitude={truck.lat}
      anchor="bottom"
      offset={CALLOUT_OFFSET_PX}
    >
      <Paper
        role="status"
        aria-live="off"
        sx={{
          pointerEvents: "none",
          whiteSpace: "nowrap",
          px: 1,
          py: 0.5,
          boxShadow: "0 2px 8px rgba(15, 23, 42, 0.16)",
        }}
      >
        <Stack spacing={0.25}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
            <Chip
              size="small"
              label={content.chipLabel}
              sx={{
                height: 18,
                fontSize: "0.68rem",
                fontWeight: 700,
                bgcolor: content.chipColor,
                // Theme paths such as "primary.main" are dark fills, so they keep white text.
                color: readableTextOn(content.chipColor),
              }}
            />
            <Typography variant="caption" sx={{ fontWeight: 700, lineHeight: 1.1 }}>
              {content.title}
            </Typography>
          </Stack>
          <Typography
            variant="caption"
            sx={{ fontSize: "0.7rem", color: "text.secondary", lineHeight: 1.2 }}
          >
            {content.detail}
          </Typography>
        </Stack>
      </Paper>
    </Marker>
  );
}
