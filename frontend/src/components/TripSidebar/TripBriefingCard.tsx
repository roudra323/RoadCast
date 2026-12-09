import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import { Box, Paper, Skeleton, Stack, Typography } from "@mui/material";
import { useTripBriefingQuery } from "@/features/briefing/briefing.hook";
import { CARD_SHADOWS } from "@/theme/theme";

export interface TripBriefingCardProps {
  /** null hides the card (no results yet, or a new analysis is loading). */
  readonly analysisId: string | null;
}

const REDUCED_MOTION_SX = {
  "@media (prefers-reduced-motion: reduce)": { "&::after": { animation: "none" } },
} as const;

/** Small label shared by the loading and loaded states. */
function BriefingLabel() {
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", color: "primary.main" }}>
      <AutoAwesomeRoundedIcon sx={{ fontSize: 16 }} aria-hidden />
      <Typography variant="overline" sx={{ lineHeight: 1.4, fontWeight: 700 }}>
        AI trip briefing
      </Typography>
    </Stack>
  );
}

/**
 * AI summary of the ranked routes, written by the backend from its own results. It only narrates:
 * the route cards stay the source of truth. Any failure hides the card rather than showing an error.
 */
export function TripBriefingCard({ analysisId }: TripBriefingCardProps) {
  const query = useTripBriefingQuery(analysisId);
  if (analysisId === null || query.isError) return null;

  const briefing = query.data;
  return (
    <Paper
      component="section"
      aria-label="AI trip briefing"
      aria-busy={briefing === undefined}
      sx={{ borderRadius: "12px", boxShadow: CARD_SHADOWS.rest, px: 1.5, pt: 1, pb: 1.5 }}
    >
      <Stack spacing={0.75}>
        <BriefingLabel />
        {briefing === undefined ? (
          <Box aria-hidden>
            <Skeleton animation="wave" variant="text" sx={{ ...REDUCED_MOTION_SX, width: "85%" }} />
            <Skeleton animation="wave" variant="text" sx={REDUCED_MOTION_SX} />
            <Skeleton animation="wave" variant="text" sx={{ ...REDUCED_MOTION_SX, width: "70%" }} />
          </Box>
        ) : (
          <>
            <Typography variant="subtitle2" component="p">
              {briefing.headline}
            </Typography>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              {briefing.summary}
            </Typography>
            {briefing.watch_outs.length > 0 ? (
              <Box component="ul" sx={{ m: 0, pl: 2.25 }}>
                {briefing.watch_outs.map((item) => (
                  <Typography key={item} component="li" variant="body2">
                    {item}
                  </Typography>
                ))}
              </Box>
            ) : null}
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Written by AI from this forecast. The route cards below have the exact figures.
            </Typography>
          </>
        )}
      </Stack>
    </Paper>
  );
}
