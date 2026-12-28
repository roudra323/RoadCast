import { Box, Typography } from "@mui/material";
import { AiCard, AiTextSkeleton } from "@/components/TripSidebar/AiCard";
import { useTripBriefingQuery } from "@/features/briefing/briefing.hook";

const TITLE = "AI trip briefing";

export interface TripBriefingCardProps {
  /** null hides the card (no results yet, or a new analysis is loading). */
  readonly analysisId: string | null;
}

/**
 * AI summary of the ranked routes, written by the backend from its own results. The route cards
 * stay the source of truth. Any failure hides the card rather than showing an error.
 */
export function TripBriefingCard({ analysisId }: TripBriefingCardProps) {
  const query = useTripBriefingQuery(analysisId);
  if (analysisId === null || query.isError) return null;

  const briefing = query.data;
  if (briefing === undefined) {
    return (
      <AiCard title={TITLE} isBusy>
        <AiTextSkeleton lineWidths={["85%", "100%", "70%"]} />
      </AiCard>
    );
  }
  return (
    <AiCard title={TITLE}>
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
    </AiCard>
  );
}
