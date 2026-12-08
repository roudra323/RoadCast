import { createTheme } from "@mui/material/styles";

export const RISK_COLORS = {
  low: "#16a34a",
  moderate: "#eab308",
  high: "#f97316",
  severe: "#dc2626",
  noTravel: "#7f1d1d",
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
