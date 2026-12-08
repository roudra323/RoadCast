import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import { Button, Paper, Stack, Typography } from "@mui/material";
import type { AnalyzeRouteRequest } from "@/features/routes/routes.schema";
import { formatDepartureLocalShort, getTimeZoneAbbreviation } from "@/utils/formatTime";

export interface TripSummaryBarProps {
  readonly trip: AnalyzeRouteRequest;
  readonly onEdit: () => void;
}

const WEIGHT_FORMAT = new Intl.NumberFormat("en-US");

function buildTripDetails(trip: AnalyzeRouteRequest): string {
  const tzBadge = trip.origin.timezone
    ? ` ${getTimeZoneAbbreviation(trip.origin.timezone, trip.departure_local)}`
    : "";
  const parts = [
    `${formatDepartureLocalShort(trip.departure_local)}${tzBadge}`,
    `${WEIGHT_FORMAT.format(trip.load_weight_lb)} lb`,
    `every ${trip.interval_miles} mi`,
  ];
  if (trip.apply_hos_breaks) parts.push("HOS");
  if (trip.demo_storm_mode) parts.push("Demo storm");
  return parts.join(" · ");
}

/** One-line recap of the analyzed trip that replaces the full form once results are shown. */
export function TripSummaryBar({ trip, onEdit }: TripSummaryBarProps) {
  return (
    <Paper sx={{ px: 1.75, py: 1.25 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        <Stack spacing={0.25} sx={{ minWidth: 0, flexGrow: 1 }}>
          <Typography
            variant="subtitle2"
            noWrap
            title={`${trip.origin.label} → ${trip.destination.label}`}
          >
            {trip.origin.label} → {trip.destination.label}
          </Typography>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            {buildTripDetails(trip)}
          </Typography>
        </Stack>
        <Button
          size="small"
          variant="outlined"
          startIcon={<EditOutlinedIcon fontSize="small" />}
          onClick={onEdit}
          aria-label="Edit trip inputs"
        >
          Edit
        </Button>
      </Stack>
    </Paper>
  );
}
