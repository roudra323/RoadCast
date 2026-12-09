import { Box, CircularProgress, LinearProgress, Paper, Stack, Typography } from "@mui/material";
import { PANEL_OCCUPIED_PX } from "@/theme/layout";

export interface MapLoadingOverlayProps {
  readonly isFetching: boolean;
  /** True when earlier results stay on the map while a new analysis runs. */
  readonly hasPreviousResults: boolean;
}

/**
 * Map-level progress feedback: a top progress bar always, plus a centered status card on the
 * first analysis (cold weather cache can take ~10 s) or a compact "Updating" chip on refetch.
 */
export function MapLoadingOverlay({ isFetching, hasPreviousResults }: MapLoadingOverlayProps) {
  if (!isFetching) {
    return null;
  }
  return (
    <>
      <LinearProgress
        aria-label="Analyzing routes"
        sx={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 20 }}
      />
      <Box
        role="status"
        aria-live="polite"
        sx={{
          position: "absolute",
          top: hasPreviousResults ? 16 : "40%",
          // Centred in the map area right of the floating panel on desktop.
          left: { xs: "50%", md: `calc(50% + ${PANEL_OCCUPIED_PX / 2}px)` },
          transform: "translateX(-50%)",
          zIndex: 20,
          pointerEvents: "none",
        }}
      >
        <Paper sx={{ px: 2, py: hasPreviousResults ? 0.75 : 1.5, boxShadow: 3 }}>
          <Stack direction="row" spacing={1.25} sx={{ alignItems: "center" }}>
            <CircularProgress size={hasPreviousResults ? 14 : 20} />
            <Box>
              <Typography variant="subtitle2" sx={{ lineHeight: 1.3 }}>
                {hasPreviousResults ? "Updating routes…" : "Analyzing routes & weather…"}
              </Typography>
              {hasPreviousResults ? null : (
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  Fetching truck corridors and hourly forecasts along each one.
                </Typography>
              )}
            </Box>
          </Stack>
        </Paper>
      </Box>
    </>
  );
}
