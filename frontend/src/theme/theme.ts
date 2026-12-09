import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ErrorRoundedIcon from "@mui/icons-material/ErrorRounded";
import InfoRoundedIcon from "@mui/icons-material/InfoRounded";
import WarningRoundedIcon from "@mui/icons-material/WarningRounded";
import { createTheme } from "@mui/material/styles";
import { createElement } from "react";
import { COARSE_POINTER, TOUCH_TARGET_PX } from "@/theme/touchTargets";

export const RISK_COLORS = {
  low: "#16a34a",
  moderate: "#eab308",
  high: "#f97316",
  severe: "#dc2626",
  noTravel: "#7f1d1d",
} as const;

/**
 * Darker shade of each risk colour for anything that carries text (chips, callouts, labels):
 * every one holds white text at WCAG AA (4.5:1). The brighter RISK_COLORS stay for map lines,
 * dots and bars, where no text sits on them.
 */
export const RISK_LABEL_COLORS = {
  low: "#15803d",
  moderate: "#a16207",
  high: "#c2410c",
  severe: "#b91c1c",
  noTravel: "#7f1d1d",
  unforecasted: "#475569",
} as const;

/**
 * The one accent hue (the logo's blue). Buttons, the selected route, the origin pin and focus
 * rings all use it, so the app reads as one product; risk colours stay reserved for weather.
 */
export const BRAND_BLUE = {
  main: "#2563eb",
  dark: "#1e40af",
  light: "#dbeafe",
} as const;

/**
 * Slate-tinted shadows for cards sitting on the white trip panel: a soft resting lift, and a
 * deeper one for hover and the selected route.
 */
export const CARD_SHADOWS = {
  rest: "0 1px 2px rgba(15, 23, 42, 0.06), 0 1px 3px rgba(15, 23, 42, 0.04)",
  raised: "0 6px 16px rgba(15, 23, 42, 0.08), 0 2px 4px rgba(15, 23, 42, 0.05)",
} as const;

/** Non-risk map chrome colors; destination uses slate so it never reads as a Severe hazard. */
export const MAP_UI_COLORS = {
  selectedRoute: BRAND_BLUE.main,
  selectedRouteCasing: BRAND_BLUE.dark,
  // Light grey so alternatives sit behind the chosen route.
  unselectedRoute: "#94a3b8",
  originPin: BRAND_BLUE.main,
  destinationPin: "#1e293b",
  markerStroke: "#ffffff",
  unforecasted: "#94a3b8",
  uncoveredBar: "#cbd5e1",
} as const;

/** Top-down tractor-trailer sprite: crimson Class-8 cab, white corrugated 53' trailer. */
export const TRUCK_SPRITE_COLORS = {
  shadow: "rgba(15, 23, 42, 0.38)",
  cabEdgeDark: "#7c0b17",
  cabShade: "#a5111f",
  cabBody: "#ea3044",
  cabMid: "#c81c2f",
  cabRoof: "#f04a5c",
  glass: "#0b1220",
  chrome: "#e5e7eb",
  hitch: "#262c33",
  trailerEdge: "#c3ccd6",
  trailerLight: "#ffffff",
  trailerMid: "#f5f7fa",
  trailerSide: "#e3e8ee",
  trailerOutline: "#8d99a6",
  trailerRib: "#d3dbe3",
  trailerDoor: "#b4bfca",
  beacon: "#40e0d0",
} as const;

/**
 * Five-stop display ramps for raw weather layers. They intentionally differ from the risk
 * palette so a calm 0 mph cell never reads as a "Low risk" green tier.
 */
export const WEATHER_SCALE_COLORS = {
  wind: ["#99f6e4", "#2dd4bf", "#0ea5e9", "#4f46e5", "#7c3aed"],
  rain: ["#bae6fd", "#38bdf8", "#2563eb", "#7c3aed", "#581c87"],
  snow: ["#cffafe", "#a5b4fc", "#818cf8", "#6366f1", "#3730a3"],
} as const;

/** Animated hazard icons on the route: grey cloud, blue rain, icy snow, teal wind. */
export const WEATHER_GLYPH_COLORS = {
  cloud: "#94a3b8",
  rain: "#2563eb",
  snow: "#6366f1",
  wind: "#0d9488",
} as const;

export interface RiskPalette {
  readonly low: string;
  readonly moderate: string;
  readonly high: string;
  readonly severe: string;
  readonly noTravel: string;
}

declare module "@mui/material/styles" {
  interface Palette {
    risk: RiskPalette;
  }
  interface PaletteOptions {
    risk?: RiskPalette;
  }
}

export const appTheme = createTheme({
  spacing: 8,
  palette: {
    mode: "light",
    primary: {
      main: BRAND_BLUE.main,
      dark: BRAND_BLUE.dark,
      light: BRAND_BLUE.light,
    },
    // Slate, not a second hue: nothing in the app should compete with the brand blue.
    secondary: {
      main: "#475569",
    },
    background: {
      default: "#f8fafc",
      paper: "#ffffff",
    },
    risk: RISK_COLORS,
  },
  shape: {
    borderRadius: 10,
  },
  typography: {
    fontFamily: '"Inter", "Roboto", "Helvetica", "Arial", sans-serif',
    h6: {
      fontWeight: 700,
      letterSpacing: "-0.01em",
    },
    subtitle2: {
      fontWeight: 600,
    },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        // Selected text uses the brand tint rather than the browser's default blue.
        "::selection": { backgroundColor: BRAND_BLUE.light, color: "#0f172a" },
        // MapLibre's zoom buttons are 29px; give fingers a full target on touch screens.
        [COARSE_POINTER]: {
          ".maplibregl-ctrl-group button": { width: TOUCH_TARGET_PX, height: TOUCH_TARGET_PX },
        },
      },
    },
    MuiAlert: {
      defaultProps: {
        // Same filled, rounded status icons as the toasts, instead of MUI's outlined defaults.
        iconMapping: {
          error: createElement(ErrorRoundedIcon, { fontSize: "inherit" }),
          warning: createElement(WarningRoundedIcon, { fontSize: "inherit" }),
          info: createElement(InfoRoundedIcon, { fontSize: "inherit" }),
          success: createElement(CheckCircleRoundedIcon, { fontSize: "inherit" }),
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          textTransform: "none",
          fontWeight: 600,
        },
      },
    },
    MuiPaper: {
      defaultProps: {
        elevation: 0,
      },
      styleOverrides: {
        root: {
          border: "1px solid #e2e8f0",
        },
      },
    },
  },
});
