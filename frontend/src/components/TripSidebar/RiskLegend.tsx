import { Box, Stack, Typography } from "@mui/material";
import { RISK_COLORS } from "@/theme/theme";

const RISK_TIERS = [
  { key: "low", label: "Low", color: RISK_COLORS.low },
  { key: "moderate", label: "Moderate", color: RISK_COLORS.moderate },
  { key: "high", label: "High", color: RISK_COLORS.high },
  { key: "severe", label: "Severe", color: RISK_COLORS.severe },
  { key: "noTravel", label: "No Travel", color: RISK_COLORS.noTravel },
] as const;

export function RiskLegend() {
  return (
    <Box
      aria-label="Weather risk severity legend"
      sx={{
        px: 1.5,
        py: 1,
        borderRadius: 1.5,
        bgcolor: "background.default",
        border: 1,
        borderColor: "divider",
      }}
    >
      <Stack
        direction="row"
        sx={{ flexWrap: "wrap", gap: 1.25, alignItems: "center", justifyContent: "space-between" }}
      >
        {RISK_TIERS.map((tier) => (
          <Stack key={tier.key} direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
            <Box
              sx={{
                width: 10,
                height: 10,
                borderRadius: "50%",
                bgcolor: tier.color,
                flexShrink: 0,
              }}
            />
            <Typography variant="caption" sx={{ fontWeight: 600, color: "text.secondary" }}>
              {tier.label}
            </Typography>
          </Stack>
        ))}
      </Stack>
    </Box>
  );
}
