import { Paper, Skeleton, Stack, type SkeletonProps } from "@mui/material";
import { CARD_SHADOWS } from "@/theme/theme";

/** Wave shimmer on every placeholder; still for users who ask for reduced motion. */
const SHIMMER_SX = {
  "@media (prefers-reduced-motion: reduce)": { "&::after": { animation: "none" } },
} as const;

/** One shimmering placeholder line or block. */
function Bone(props: SkeletonProps) {
  return <Skeleton animation="wave" {...props} sx={{ ...SHIMMER_SX, ...props.sx }} />;
}

/**
 * Loading stand-in shaped like a RouteCard: same frame, and a placeholder for each line (route
 * name and badge, time and arrival, the "vs fastest" chip, the risk bar, its breakdown and the
 * average risk), so the list does not jump when the real cards arrive.
 */
export function RouteCardSkeleton() {
  return (
    <Paper
      aria-hidden
      sx={{ borderRadius: "12px", boxShadow: CARD_SHADOWS.rest, px: 1.5, pt: 1.25, pb: 1.5 }}
    >
      <Stack spacing={0.75}>
        <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center" }}>
          <Bone variant="text" sx={{ flexGrow: 1, maxWidth: "55%", fontSize: "1.1rem" }} />
          <Bone variant="rounded" width={88} height={22} sx={{ ml: "auto", borderRadius: 99 }} />
        </Stack>
        <Bone variant="text" sx={{ width: "90%" }} />
        <Bone variant="text" sx={{ width: "35%" }} />
        <Bone variant="rounded" width={150} height={22} sx={{ borderRadius: 99 }} />
        <Bone variant="rounded" height={8} sx={{ borderRadius: 99, mt: 0.5 }} />
        <Bone variant="text" sx={{ width: "45%", fontSize: "0.75rem" }} />
        <Bone variant="text" sx={{ width: "30%", fontSize: "0.75rem" }} />
      </Stack>
    </Paper>
  );
}
