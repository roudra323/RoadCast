import { Box, Stack, Typography } from "@mui/material";
import { InfoTip } from "@/components/common/InfoTip";
import { RISK_COLORS } from "@/theme/theme";
import { formatAvgRisk } from "@/utils/avgRiskFormat";

/** The 1–5 tier scores the backend averages; labels and colours only, no thresholds. */
const RISK_SCALE: readonly {
  readonly score: number;
  readonly label: string;
  readonly color: string;
}[] = [
  { score: 1, label: "Low", color: RISK_COLORS.low },
  { score: 2, label: "Moderate", color: RISK_COLORS.moderate },
  { score: 3, label: "High", color: RISK_COLORS.high },
  { score: 4, label: "Severe", color: RISK_COLORS.severe },
  { score: 5, label: "No Travel", color: RISK_COLORS.noTravel },
];

export interface AvgRiskInfoProps {
  /** Backend `avg_risk`, or null when no mile of the route has a forecast. */
  readonly avgRisk: number | null;
  /** Shared by every card in the list, so routes ranked apart never read as equal. */
  readonly decimals: number;
}

/** Average-risk caption with an info button whose tooltip explains the 1–5 scale. */
export function AvgRiskInfo({ avgRisk, decimals }: AvgRiskInfoProps) {
  if (avgRisk === null) {
    return (
      <Typography variant="caption" sx={{ color: "text.secondary" }}>
        No forecast coverage
      </Typography>
    );
  }

  const shown = formatAvgRisk(avgRisk, decimals);
  return (
    <Stack direction="row" sx={{ alignItems: "center", gap: 0.25 }}>
      <Typography variant="caption" sx={{ color: "text.secondary" }}>
        Avg risk {shown} (1–5)
      </Typography>
      <InfoTip label="What average risk means">
        <RiskScaleCard avgRisk={avgRisk} shown={shown} />
      </InfoTip>
    </Stack>
  );
}

/** Tooltip card explaining the 1–5 risk scale, with the tier nearest this route's average marked. */
function RiskScaleCard(props: { readonly avgRisk: number; readonly shown: string }) {
  const { avgRisk, shown } = props;
  // Marks the tier this route's average sits closest to.
  const nearestScore = Math.round(avgRisk);

  return (
    <Stack spacing={1}>
      <Typography variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
        Average risk: {shown}
      </Typography>
      <Typography variant="caption" sx={{ color: "text.secondary", lineHeight: 1.4 }}>
        Each checkpoint gets a score from 1 to 5. The average weighs each score by the miles it
        covers. 1.00 means clear the whole way.
      </Typography>
      <Stack component="ul" spacing={0.5} sx={{ m: 0, p: 0, listStyle: "none" }}>
        {RISK_SCALE.map((step) => (
          <Stack
            component="li"
            key={step.score}
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ alignItems: "center" }}
          >
            <Box
              sx={{ width: 10, height: 10, borderRadius: 0.5, bgcolor: step.color, flexShrink: 0 }}
            />
            <Typography variant="caption" sx={{ fontWeight: 600, width: 12 }}>
              {step.score}
            </Typography>
            <Typography variant="caption">{step.label}</Typography>
            {step.score === nearestScore ? (
              <Typography
                variant="caption"
                sx={{
                  ml: "auto",
                  px: 0.75,
                  borderRadius: 1,
                  color: "primary.dark",
                  bgcolor: "primary.light",
                  fontWeight: 700,
                }}
              >
                This route
              </Typography>
            ) : null}
          </Stack>
        ))}
      </Stack>
      <Typography variant="caption" sx={{ color: "text.secondary", lineHeight: 1.4 }}>
        Miles without a forecast are left out. Routes rank by No Travel, Severe and High miles
        first; the average only breaks ties.
      </Typography>
    </Stack>
  );
}
