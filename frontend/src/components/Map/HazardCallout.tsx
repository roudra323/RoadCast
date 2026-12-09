import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import { Box, Stack, Typography } from "@mui/material";
import { Marker } from "react-map-gl/maplibre";
import type { Checkpoint } from "@/features/routes/routes.schema";
import { readableTextOn } from "@/utils/colorContrast";
import { getRiskLabelColor } from "@/utils/mapLayers";
import { quietMarkerWrapper } from "@/utils/markerA11y";
import { describeWhen, type RouteWarning } from "@/utils/routeWarning";

/** Lifts the bubble so its pointer tip lands on the checkpoint dot. */
const CALLOUT_OFFSET_PX: [number, number] = [0, -10];
const POINTER_PX = 7;

export interface HazardCalloutProps {
  readonly warning: RouteWarning;
  /** Where the bubble points: the warning's first checkpoint at the worst tier. */
  readonly checkpoint: Checkpoint;
}

/**
 * One map bubble at the selected route's worst hazard, echoing the panel's warning. Decorative
 * for screen readers: the same facts are in the planner's "Weather warning" note.
 */
export function HazardCallout({ warning, checkpoint }: HazardCalloutProps) {
  const fill = getRiskLabelColor(warning.level);
  const textColor = readableTextOn(fill);

  return (
    <Marker
      ref={(marker) => quietMarkerWrapper(marker, { decorative: true })}
      longitude={checkpoint.lon}
      latitude={checkpoint.lat}
      anchor="bottom"
      offset={CALLOUT_OFFSET_PX}
    >
      <Box
        sx={{
          position: "relative",
          pointerEvents: "none",
          whiteSpace: "nowrap",
          px: 1.25,
          py: 0.75,
          borderRadius: "10px",
          bgcolor: fill,
          color: textColor,
          boxShadow: "0 4px 12px rgba(15, 23, 42, 0.25)",
          // Pointer drawn in the same fill, centred under the bubble.
          "&::after": {
            content: '""',
            position: "absolute",
            left: "50%",
            bottom: -POINTER_PX + 1,
            transform: "translateX(-50%)",
            borderLeft: `${POINTER_PX}px solid transparent`,
            borderRight: `${POINTER_PX}px solid transparent`,
            borderTop: `${POINTER_PX}px solid ${fill}`,
          },
        }}
      >
        <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
          <WarningAmberRoundedIcon sx={{ fontSize: 18 }} />
          <Stack>
            <Typography variant="caption" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
              {warning.label}
              {checkpoint.trigger_reason ? ` · ${checkpoint.trigger_reason}` : ""}
            </Typography>
            <Typography
              variant="caption"
              sx={{ fontSize: "0.7rem", lineHeight: 1.2, opacity: 0.9 }}
            >
              {describeWhen(checkpoint.elapsed_sec)}
            </Typography>
          </Stack>
        </Stack>
      </Box>
    </Marker>
  );
}
