import { Alert, Stack } from "@mui/material";

export interface AdvisoryBannerProps {
  readonly demoStormActive: boolean;
  readonly delayRecommended: boolean;
  readonly staleWeatherUsed: boolean;
  readonly heatmapUnavailable: boolean;
  readonly routeNotice: string | null;
  readonly errorMessage: string | null;
}

export function AdvisoryBanner({
  demoStormActive,
  delayRecommended,
  staleWeatherUsed,
  heatmapUnavailable,
  routeNotice,
  errorMessage,
}: AdvisoryBannerProps) {
  if (
    !demoStormActive &&
    !delayRecommended &&
    !staleWeatherUsed &&
    !heatmapUnavailable &&
    !routeNotice &&
    !errorMessage
  ) {
    return null;
  }

  return (
    <Stack spacing={1}>
      {demoStormActive ? (
        <Alert severity="warning" variant="outlined">
          Demo Storm Mode Active — Simulated storm cell overlaid for deterministic testing.
        </Alert>
      ) : null}
      {delayRecommended ? (
        <Alert severity="error">
          No Safe Route — All candidate corridors encounter No Travel conditions. Delay departure
          recommended.
        </Alert>
      ) : null}
      {staleWeatherUsed ? (
        <Alert severity="info">
          Serving cached weather forecast for one or more corridor cells due to upstream rate
          limits.
        </Alert>
      ) : null}
      {heatmapUnavailable ? (
        <Alert severity="info">
          0–48h corridor heatmap temporarily unavailable due to weather API quota protection; route
          checkpoints remain active.
        </Alert>
      ) : null}
      {routeNotice ? <Alert severity="info">{routeNotice}</Alert> : null}
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
    </Stack>
  );
}
