import { Box } from "@mui/material";
import { keyframes } from "@mui/material/styles";
import type { WeatherMetric } from "@/features/routes/routes.schema";
import { WEATHER_GLYPH_COLORS } from "@/theme/theme";

const fall = keyframes`
  0% { transform: translateY(-2px); opacity: 0; }
  30% { opacity: 1; }
  100% { transform: translateY(5px); opacity: 0; }
`;

const drift = keyframes`
  0% { stroke-dashoffset: 24; }
  100% { stroke-dashoffset: 0; }
`;

/** Loops forever but stays still for anyone who asked the system for less motion. */
const LOOP_SX = {
  "& .wx-fall": { animation: `${fall} 1.1s linear infinite` },
  "& .wx-fall-slow": { animation: `${fall} 2.2s linear infinite` },
  "& .wx-drift": { strokeDasharray: "12 12", animation: `${drift} 1.6s linear infinite` },
  "@media (prefers-reduced-motion: reduce)": {
    "& .wx-fall, & .wx-fall-slow, & .wx-drift": { animation: "none", opacity: 1 },
  },
} as const;

const CLOUD_PATH = "M7 12a3.5 3.5 0 0 1 .6-6.95A4.5 4.5 0 0 1 16.3 6 3 3 0 0 1 17 12Z";

/** Cloud with drops (rain) or flakes (snow) falling from it. */
function PrecipGlyph({ metric }: { readonly metric: "rain" | "snow" }) {
  const isSnow = metric === "snow";
  const color = isSnow ? WEATHER_GLYPH_COLORS.snow : WEATHER_GLYPH_COLORS.rain;
  const className = isSnow ? "wx-fall-slow" : "wx-fall";
  return (
    <>
      <path d={CLOUD_PATH} fill={WEATHER_GLYPH_COLORS.cloud} />
      {[8, 12, 16].map((x, i) =>
        isSnow ? (
          <circle
            key={x}
            className={className}
            cx={x}
            cy={16}
            r={1.3}
            fill={color}
            style={{ animationDelay: `${i * 0.7}s` }}
          />
        ) : (
          <line
            key={x}
            className={className}
            x1={x}
            y1={14.5}
            x2={x - 1}
            y2={17.5}
            stroke={color}
            strokeWidth={1.6}
            strokeLinecap="round"
            style={{ animationDelay: `${i * 0.35}s` }}
          />
        ),
      )}
    </>
  );
}

/** Three gusting streamlines that drift across. */
function WindGlyph() {
  return (
    <g
      className="wx-drift"
      fill="none"
      stroke={WEATHER_GLYPH_COLORS.wind}
      strokeWidth={1.8}
      strokeLinecap="round"
    >
      <path d="M3 8h11a2.5 2.5 0 1 0-2.5-2.5" />
      <path d="M3 12h15a2.5 2.5 0 1 1-2.5 2.5" />
      <path d="M3 16h8" />
    </g>
  );
}

/** Small animated icon for one weather hazard; decorative, the text lives in the card. */
export function WeatherGlyph({ metric }: { readonly metric: WeatherMetric }) {
  return (
    <Box
      component="svg"
      viewBox="0 0 22 20"
      aria-hidden
      sx={{ width: 20, height: 18, display: "block", overflow: "visible", ...LOOP_SX }}
    >
      {metric === "wind" ? <WindGlyph /> : <PrecipGlyph metric={metric} />}
    </Box>
  );
}
