import { Box } from "@mui/material";
import { keyframes } from "@mui/material/styles";
import { Marker } from "react-map-gl/maplibre";
import { MAP_UI_COLORS } from "@/theme/theme";
import type { LonLat } from "@/utils/routeGeometry";
import { quietMarkerWrapper } from "@/utils/markerA11y";

export interface EndpointPinsProps {
  readonly originCoord: LonLat | null;
  readonly destCoord: LonLat | null;
  readonly originLabel: string;
  readonly destinationLabel: string;
}

type PinKind = "origin" | "destination";

interface PinProps {
  readonly coord: LonLat;
  readonly label: string;
  readonly kind: PinKind;
}

const WHITE = MAP_UI_COLORS.markerStroke;
const PIN_WIDTH_PX = 30;
const PIN_HEIGHT_PX = 44;
/** Overshoot then settle: the pin lands, dips a hair, and rests. */
const DROP_EASE = "cubic-bezier(0.34, 1.56, 0.64, 1)";
const DROP_MS = 420;

const drop = keyframes`
  from { opacity: 0; transform: translateY(-36px); }
  40% { opacity: 1; }
  to { opacity: 1; transform: none; }
`;

const shadowGrow = keyframes`
  from { opacity: 0; transform: translateX(-50%) scale(0.4); }
  to { opacity: 1; transform: translateX(-50%) scale(1); }
`;

/** Teardrop body with its tip at (0, 0); the head is a 17-unit circle centred at (0, -34). */
const TEARDROP_PATH = "M-1 -1.8L-14.7 -25.5A17 17 0 1 1 14.7 -25.5L1 -1.8Q0 0.5 -1 -1.8Z";
const GLOSS_PATH = "M13 -41.9A15.2 15.2 0 1 0 -11.9 -24.5A15.2 15.2 0 0 1 13 -41.9Z";

/** Start: a white disc with a coloured centre, like a ring. Finish: a small checkered flag. */
function PinFace({ kind, color }: { readonly kind: PinKind; readonly color: string }) {
  if (kind === "origin") {
    return (
      <>
        <circle cy={-34} r={8} fill={WHITE} />
        <circle cy={-34} r={3.6} fill={color} />
      </>
    );
  }
  return (
    <>
      <circle cy={-34} r={8.5} fill={WHITE} />
      <path d="M-3.6 -28.5V-40" stroke={color} strokeWidth={1.4} strokeLinecap="round" />
      <rect x={-3} y={-40} width={7.6} height={5.4} fill={WHITE} stroke={color} strokeWidth={0.8} />
      <path d="M-3 -40h1.9v1.8h-1.9zM0.8 -40h1.9v1.8h-1.9zM-1.1 -38.2h1.9v1.8h-1.9z" fill={color} />
      <path
        d="M2.7 -38.2h1.9v1.8h-1.9zM-3 -36.4h1.9v1.8h-1.9zM0.8 -36.4h1.9v1.8h-1.9z"
        fill={color}
      />
    </>
  );
}

/** Glossy teardrop pin whose tip sits exactly on the point, dropping in when it appears. */
function TeardropPin({ coord, label, kind }: PinProps) {
  const color = kind === "origin" ? MAP_UI_COLORS.originPin : MAP_UI_COLORS.destinationPin;
  return (
    <Marker
      ref={(marker) => quietMarkerWrapper(marker, { decorative: true })}
      longitude={coord[0]}
      latitude={coord[1]}
      anchor="bottom"
    >
      <Box
        role="img"
        aria-label={label}
        title={label}
        sx={{
          position: "relative",
          width: PIN_WIDTH_PX,
          height: PIN_HEIGHT_PX,
          "@media (prefers-reduced-motion: reduce)": { "& *": { animation: "none !important" } },
        }}
      >
        {/* Ground shadow stays on the point while the pin falls onto it. */}
        <Box
          sx={{
            position: "absolute",
            left: "50%",
            bottom: -3,
            width: 16,
            height: 6,
            borderRadius: "50%",
            bgcolor: "rgba(15, 23, 42, 0.35)",
            filter: "blur(1px)",
            transform: "translateX(-50%)",
            animation: `${shadowGrow} ${DROP_MS}ms ease-out both`,
          }}
        />
        <Box
          component="svg"
          viewBox="-18 -52 36 52"
          width={PIN_WIDTH_PX}
          height={PIN_HEIGHT_PX}
          sx={{
            position: "relative",
            display: "block",
            overflow: "visible",
            animation: `${drop} ${DROP_MS}ms ${DROP_EASE} both`,
          }}
        >
          <path d={TEARDROP_PATH} fill={color} stroke={WHITE} strokeWidth={1.6} />
          <path
            d="M13.3 -23L-4.5 -7.8L-1 -1.8Q0 0.5 1 -1.8Z"
            fill="rgb(15, 23, 42)"
            opacity={0.16}
          />
          <path d={GLOSS_PATH} fill={WHITE} opacity={0.22} />
          <PinFace kind={kind} color={color} />
        </Box>
      </Box>
    </Marker>
  );
}

/** Start and finish pins; keyed by coordinate so a newly picked place drops in again. */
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
          key={`origin:${originCoord.join(",")}`}
          coord={originCoord}
          label={`Start: ${originLabel}`}
          kind="origin"
        />
      ) : null}
      {destCoord ? (
        <TeardropPin
          key={`destination:${destCoord.join(",")}`}
          coord={destCoord}
          label={`Destination: ${destinationLabel}`}
          kind="destination"
        />
      ) : null}
    </>
  );
}
