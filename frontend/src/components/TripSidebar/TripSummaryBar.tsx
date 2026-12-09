import EditRoundedIcon from "@mui/icons-material/EditRounded";
import { Box, Button, Stack, Typography } from "@mui/material";
import type { AnalyzeRouteRequest } from "@/features/routes/routes.schema";
import { formatDepartureLocalShort, getTimeZoneAbbreviation } from "@/utils/formatTime";
import { shortPlaceLabel } from "@/utils/placeLabel";

export interface TripSummaryBarProps {
  readonly trip: AnalyzeRouteRequest;
  readonly onEdit: () => void;
}

const WEIGHT_FORMAT = new Intl.NumberFormat("en-US");

/** Second line of the trip summary: departure with time zone, cargo weight and check interval. */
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
    // A tinted strip, not a card: the planner panel is already the container.
    <Box sx={{ px: 1.5, py: 1.25, borderRadius: "12px", bgcolor: "action.hover" }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        <Stack spacing={0.25} sx={{ minWidth: 0, flexGrow: 1 }}>
          {/* Full labels stay in the hover title; the visible line drops the US country name. */}
          <Typography
            variant="subtitle2"
            noWrap
            title={`${trip.origin.label} → ${trip.destination.label}`}
          >
            {shortPlaceLabel(trip.origin.label)} → {shortPlaceLabel(trip.destination.label)}
          </Typography>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            {buildTripDetails(trip)}
          </Typography>
        </Stack>
        <Button
          size="small"
          variant="outlined"
          startIcon={<EditRoundedIcon fontSize="small" />}
          onClick={onEdit}
          aria-label="Edit trip inputs"
        >
          Edit
        </Button>
      </Stack>
    </Box>
  );
}
