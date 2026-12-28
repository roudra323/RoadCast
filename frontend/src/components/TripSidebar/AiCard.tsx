import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import { Box, Paper, Skeleton, Stack, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { CARD_SHADOWS } from "@/theme/theme";

export interface AiCardProps {
  readonly title: string;
  readonly isBusy?: boolean;
  readonly children: ReactNode;
}

/** Titled card shared by the AI features in the trip panel. */
export function AiCard({ title, isBusy = false, children }: AiCardProps) {
  return (
    <Paper
      component="section"
      aria-label={title}
      aria-busy={isBusy}
      sx={{ borderRadius: "12px", boxShadow: CARD_SHADOWS.rest, px: 1.5, pt: 1, pb: 1.5 }}
    >
      <Stack spacing={1}>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", color: "primary.main" }}>
          <AutoAwesomeRoundedIcon sx={{ fontSize: 16 }} aria-hidden />
          <Typography variant="overline" sx={{ lineHeight: 1.4, fontWeight: 700 }}>
            {title}
          </Typography>
        </Stack>
        {children}
      </Stack>
    </Paper>
  );
}

/** Placeholder lines shown while AI text loads; still for people who prefer reduced motion. */
export function AiTextSkeleton({ lineWidths }: { readonly lineWidths: readonly string[] }) {
  return (
    <Box aria-hidden>
      {lineWidths.map((width) => (
        <Skeleton
          key={width}
          animation="wave"
          variant="text"
          sx={{
            width,
            "@media (prefers-reduced-motion: reduce)": { "&::after": { animation: "none" } },
          }}
        />
      ))}
    </Box>
  );
}
