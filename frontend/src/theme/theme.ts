import { createTheme } from "@mui/material/styles";

export const RISK_COLORS = {
  low: "#16a34a",
  moderate: "#eab308",
  high: "#f97316",
  severe: "#dc2626",
  noTravel: "#7f1d1d",
} as const;

/** Non-risk map chrome colors; destination uses slate so it never reads as a Severe hazard. */
export const MAP_UI_COLORS = {
  selectedRoute: "#0f4c5c",
  selectedRouteCasing: "#0f172a",
  unselectedRoute: "#64748b",
  truckMarker: "#1d4ed8",
  originPin: "#0f4c5c",
  destinationPin: "#1e293b",
  markerStroke: "#ffffff",
  unforecasted: "#94a3b8",
  uncoveredBar: "#cbd5e1",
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
      main: "#0f4c5c",
    },
    secondary: {
      main: "#1d4ed8",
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
