import PlaceOutlinedIcon from "@mui/icons-material/PlaceOutlined";
import { Chip, Stack } from "@mui/material";
import type { RiskLevel, RouteMetrics } from "@/features/routes/routes.schema";
import { formatMiles } from "@/utils/formatDistance";
import { listHazardMileage } from "@/utils/riskMileage";

export interface HazardChipsProps {
  readonly metrics: RouteMetrics;
  readonly routeName: string;
  readonly onFocusHazard: (level: RiskLevel) => void;
}

/** Clickable High / Severe / No Travel mileage chips that jump the map and timeline to the stretch. */
export function HazardChips({ metrics, routeName, onFocusHazard }: HazardChipsProps) {
  const hazards = listHazardMileage(metrics);
  if (hazards.length === 0) {
    return null;
  }
  return (
    <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.75 }}>
      {hazards.map((hazard) => (
        <Chip
          key={hazard.level}
          size="small"
          variant="outlined"
          icon={<PlaceOutlinedIcon />}
          label={`${hazard.label} · ${formatMiles(hazard.miles)}`}
          onClick={() => onFocusHazard(hazard.level)}
          aria-label={`Show first ${hazard.label} stretch on ${routeName}`}
          sx={{
            fontWeight: 700,
            color: hazard.color,
            borderColor: hazard.color,
            "& .MuiChip-icon": { color: hazard.color },
          }}
        />
      ))}
    </Stack>
  );
}
