import EditRoundedIcon from "@mui/icons-material/EditRounded";
import { alpha, Box, Button, buttonClasses, Stack, Typography } from "@mui/material";
import type { AnalyzeRouteRequest } from "@/features/routes/routes.schema";
import { CARD_SHADOWS } from "@/theme/theme";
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
    // Clicking anywhere opens the form; the Edit button stays the keyboard and screen-reader target.
    <Box
      onClick={onEdit}
      sx={(theme) => ({
        px: 1.5,
        py: 1.25,
        borderRadius: "12px",
        bgcolor: "action.hover",
        // Transparent until hover, so the lift adds no layout shift.
        border: "1px solid transparent",
        cursor: "pointer",
        transition:
          "border-color 150ms ease-out, background-color 150ms ease-out, box-shadow 150ms ease-out",
        // Same lift as an unselected route card, only where a pointer can hover.
        "@media (hover: hover)": {
          "&:hover": {
            bgcolor: "background.paper",
            borderColor: alpha(theme.palette.primary.main, 0.35),
            boxShadow: CARD_SHADOWS.raised,
          },
          [`&:hover .${buttonClasses.root}`]: {
            bgcolor: "primary.main",
            borderColor: "primary.main",
            color: "primary.contrastText",
          },
        },
      })}
    >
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
          onClick={(event) => {
            // The strip listens too; stop here so one click opens the form once.
            event.stopPropagation();
            onEdit();
          }}
          aria-label="Edit trip inputs"
        >
          Edit
        </Button>
      </Stack>
    </Box>
  );
}
