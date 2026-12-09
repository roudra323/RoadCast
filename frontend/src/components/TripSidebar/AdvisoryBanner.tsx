import { Alert, AlertTitle, Button, Stack, Typography } from "@mui/material";
import type { ErrorPresentation } from "@/utils/errorPresentation";

export interface AdvisoryBannerProps {
  readonly demoStormActive: boolean;
  readonly delayRecommended: boolean;
  readonly staleWeatherUsed: boolean;
  readonly heatmapUnavailable: boolean;
  readonly routeNotice: string | null;
  readonly error: ErrorPresentation | null;
  readonly onRetry: () => void;
}

/** Alerts for demo storm mode, a recommended delay, stale weather, missing heatmap, route notices and request errors. */
export function AdvisoryBanner({
  demoStormActive,
  delayRecommended,
  staleWeatherUsed,
  heatmapUnavailable,
  routeNotice,
  error,
  onRetry,
}: AdvisoryBannerProps) {
  if (
    !demoStormActive &&
    !delayRecommended &&
    !staleWeatherUsed &&
    !heatmapUnavailable &&
    !routeNotice &&
    !error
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
      {error ? (
        <Alert
          severity={error.severity}
          role="alert"
          action={
            error.retryable ? (
              <Button color="inherit" size="small" onClick={onRetry} sx={{ fontWeight: 700 }}>
                Retry
              </Button>
            ) : undefined
          }
        >
          <AlertTitle sx={{ mb: 0.25 }}>{error.title}</AlertTitle>
          {error.message}
          {error.hint ? (
            <Typography variant="caption" component="p" sx={{ mt: 0.5 }}>
              {error.hint}
            </Typography>
          ) : null}
        </Alert>
      ) : null}
    </Stack>
  );
}
