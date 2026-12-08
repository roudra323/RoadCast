import FlagIcon from "@mui/icons-material/Flag";
import TripOriginIcon from "@mui/icons-material/TripOrigin";
import { Box } from "@mui/material";
import type { ReactNode } from "react";
import { Marker } from "react-map-gl/maplibre";
import { MAP_UI_COLORS } from "@/theme/theme";
import type { LonLat } from "@/utils/routeGeometry";

export interface EndpointPinsProps {
  readonly originCoord: LonLat | null;
  readonly destCoord: LonLat | null;
  readonly originLabel: string;
  readonly destinationLabel: string;
}

interface PinProps {
  readonly coord: LonLat;
  readonly label: string;
  readonly color: string;
  readonly icon: ReactNode;
}

/** A 28px square rotated 45° overhangs its layout box by ~6px; lift it so the tip hits the point. */
const TEARDROP_TIP_OFFSET_PX: [number, number] = [0, -6];

/** Teardrop pin whose tip sits exactly on the route endpoint. */
function TeardropPin({ coord, label, color, icon }: PinProps) {
  return (
    <Marker
      longitude={coord[0]}
      latitude={coord[1]}
      anchor="bottom"
      offset={TEARDROP_TIP_OFFSET_PX}
    >
      <Box
        role="img"
        aria-label={label}
        title={label}
        sx={{
          width: 28,
          height: 28,
          borderRadius: "50% 50% 50% 0",
          transform: "rotate(-45deg)",
          bgcolor: color,
          border: 2,
          borderColor: "common.white",
          boxShadow: "0 3px 8px rgba(15, 23, 42, 0.35)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "common.white",
          "& > svg": { transform: "rotate(45deg)", fontSize: 15 },
        }}
      >
        {icon}
      </Box>
    </Marker>
  );
}

/** Start and finish pins; deliberately unlettered so they never collide with Route A/B/C names. */
export function EndpointPins({
  originCoord,
  destCoord,
  originLabel,
  destinationLabel,
}: EndpointPinsProps) {
  return (
    <>
      {originCoord ? (
        <TeardropPin
          coord={originCoord}
          label={`Start: ${originLabel}`}
          color={MAP_UI_COLORS.originPin}
          icon={<TripOriginIcon />}
        />
      ) : null}
      {destCoord ? (
        <TeardropPin
          coord={destCoord}
          label={`Destination: ${destinationLabel}`}
          color={MAP_UI_COLORS.destinationPin}
          icon={<FlagIcon />}
        />
      ) : null}
    </>
  );
}
