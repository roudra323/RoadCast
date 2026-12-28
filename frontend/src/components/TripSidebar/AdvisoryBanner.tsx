import { Alert, Stack } from "@mui/material";

export interface AdvisoryBannerProps {
  readonly demoStormActive: boolean;
  readonly delayRecommended: boolean;
  readonly staleWeatherUsed: boolean;
  readonly heatmapUnavailable: boolean;
  readonly routeNotice: string | null;
}

/** Alerts for demo storm mode, a recommended delay, stale weather, missing heatmap and route notices. */
export function AdvisoryBanner({
  demoStormActive,
  delayRecommended,
  staleWeatherUsed,
  heatmapUnavailable,
  routeNotice,
}: AdvisoryBannerProps) {
  if (
    !demoStormActive &&
    !delayRecommended &&
    !staleWeatherUsed &&
    !heatmapUnavailable &&
    !routeNotice
  ) {
    return null;
  }

  return (
    <Stack spacing={1}>
      {demoStormActive ? (
        <Alert severity="warning" variant="outlined">
          Demo storm mode is on. The storm shown is made up, not real weather.
        </Alert>
      ) : null}
      {delayRecommended ? (
        <Alert severity="error">
          No safe route right now. Every route has No Travel conditions. Consider leaving later.
        </Alert>
      ) : null}
      {staleWeatherUsed ? (
        <Alert severity="info">
          Some forecasts may be slightly out of date because fresh data wasn't available.
        </Alert>
      ) : null}
      {heatmapUnavailable ? (
        <Alert severity="info">
          The 48-hour weather layer is unavailable right now. Route checkpoints still work.
        </Alert>
      ) : null}
      {routeNotice ? <Alert severity="info">{routeNotice}</Alert> : null}
    </Stack>
  );
}
