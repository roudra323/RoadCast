import { Alert, Stack } from "@mui/material";

export interface AdvisoryBannerProps {
  readonly demoStormActive: boolean;
  readonly delayRecommended: boolean;
  readonly routeNotice: string | null;
  readonly errorMessage: string | null;
}

export function AdvisoryBanner({
  demoStormActive,
  delayRecommended,
  routeNotice,
  errorMessage,
}: AdvisoryBannerProps) {
  if (!demoStormActive && !delayRecommended && !routeNotice && !errorMessage) {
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
      {routeNotice ? <Alert severity="info">{routeNotice}</Alert> : null}
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
    </Stack>
  );
}
