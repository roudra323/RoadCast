import { Box } from "@mui/material";
import { Marker } from "react-map-gl/maplibre";
import { WeatherGlyph } from "@/components/Map/WeatherGlyph";
import type { Checkpoint } from "@/features/routes/routes.schema";
import { getCheckpointEdgeOffsetPx } from "@/utils/checkpointPaint";
import { getRiskLabelColor } from "@/utils/mapLayers";
import { selectWeatherBadges } from "@/utils/weatherBadges";

export interface WeatherBadgesProps {
  /** Selected route's checkpoints; badges mark where each stretch of flagged weather starts. */
  readonly checkpoints: readonly Checkpoint[];
}

/** Gap between the badge and the top of its checkpoint dot. */
const BADGE_GAP_PX = 4;

/** Animated rain, snow and wind icons floating above the checkpoints the backend flagged. */
export function WeatherBadges({ checkpoints }: WeatherBadgesProps) {
  return selectWeatherBadges(checkpoints).map(({ checkpoint, metrics }) => (
    <Marker
      key={checkpoint.index}
      longitude={checkpoint.lon}
      latitude={checkpoint.lat}
      anchor="bottom"
      offset={[0, -(getCheckpointEdgeOffsetPx(checkpoint.risk_level) + BADGE_GAP_PX)]}
      // Decorative: the dot below stays the thing to hover and click.
      style={{ pointerEvents: "none" }}
    >
      <Box
        aria-hidden
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.25,
          px: 0.5,
          py: 0.25,
          borderRadius: 99,
          bgcolor: "background.paper",
          border: 2,
          borderColor: getRiskLabelColor(checkpoint.risk_level),
          boxShadow: 2,
        }}
      >
        {metrics.map((metric) => (
          <WeatherGlyph key={metric} metric={metric} />
        ))}
      </Box>
    </Marker>
  ));
}
