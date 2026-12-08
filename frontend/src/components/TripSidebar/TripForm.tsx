import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import { Button, Chip, InputAdornment, Paper, Stack, TextField, Typography } from "@mui/material";
import { zodResolver } from "@hookform/resolvers/zod";
import { DateTimePicker } from "@mui/x-date-pickers/DateTimePicker";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { LocationField } from "@/components/TripSidebar/LocationField";
import { IntervalToggleField, TripModeSwitches } from "@/components/TripSidebar/TripOptionFields";
import {
  analyzeRouteRequestSchema,
  type AnalyzeRouteRequest,
} from "@/features/routes/routes.schema";
import {
  DEPARTURE_DISPLAY_FORMAT,
  formatDepartureLocal,
  getDefaultDepartureLocal,
  getOriginNowWallClock,
  getTimeZoneAbbreviation,
  normalizeIanaTimeZone,
  parseDepartureLocal,
} from "@/utils/formatTime";

export interface TripFormProps {
  /** Last analyzed trip; seeds the form so a remount never reverts to the LA → Denver defaults. */
  readonly initialTrip: AnalyzeRouteRequest | null;
  readonly isSubmitting: boolean;
  readonly onSubmitTrip: (payload: AnalyzeRouteRequest) => void;
}

const DEFAULT_ORIGIN_TIMEZONE = "America/Los_Angeles";

function buildDefaultFormValues(): AnalyzeRouteRequest {
  return {
    origin: {
      lat: 34.0522,
      lon: -118.2437,
      label: "Los Angeles, CA",
      timezone: DEFAULT_ORIGIN_TIMEZONE,
    },
    destination: {
      lat: 39.7392,
      lon: -104.9903,
      label: "Denver, CO",
      timezone: "America/Denver",
    },
    departure_local: getDefaultDepartureLocal(DEFAULT_ORIGIN_TIMEZONE),
    load_weight_lb: 42_000,
    interval_miles: 25,
    apply_hos_breaks: false,
    demo_storm_mode: false,
  };
}

export function TripForm({ initialTrip, isSubmitting, onSubmitTrip }: TripFormProps) {
  const [defaultValues] = useState(() => initialTrip ?? buildDefaultFormValues());
  const {
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<AnalyzeRouteRequest>({
    resolver: zodResolver(analyzeRouteRequestSchema),
    defaultValues,
  });

  const originTz = normalizeIanaTimeZone(watch("origin.timezone") ?? DEFAULT_ORIGIN_TIMEZONE);
  const departureLocal = watch("departure_local");
  const originTzBadge = getTimeZoneAbbreviation(originTz, departureLocal);
  const originNowWallClock = getOriginNowWallClock(originTz);
  const originTodayDate = originNowWallClock.slice(0, 10);
  const originReferenceDate = parseDepartureLocal(originNowWallClock);

  return (
    <Paper component="form" onSubmit={handleSubmit(onSubmitTrip)} sx={{ p: 2 }}>
      <Stack spacing={2}>
        <LocationField
          name="origin"
          label="Origin"
          control={control}
          errorMessage={errors.origin?.label?.message ?? errors.origin?.message}
        />

        <LocationField
          name="destination"
          label="Destination"
          control={control}
          errorMessage={errors.destination?.label?.message ?? errors.destination?.message}
        />

        <Stack spacing={0.75}>
          <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
            <Typography variant="caption" sx={{ fontWeight: 600, color: "text.secondary" }}>
              Departure (Origin Local Time)
            </Typography>
            <Chip size="small" label={`Origin: ${originTzBadge}`} variant="outlined" />
          </Stack>
          <Controller
            name="departure_local"
            control={control}
            render={({ field }) => (
              <DateTimePicker
                value={parseDepartureLocal(field.value)}
                onChange={(value) => field.onChange(formatDepartureLocal(value))}
                timezone="UTC"
                {...(originReferenceDate !== null ? { referenceDate: originReferenceDate } : {})}
                format={DEPARTURE_DISPLAY_FORMAT}
                ampm
                timeSteps={{ minutes: 5 }}
                slots={{
                  openPickerIcon: CalendarMonthOutlinedIcon,
                }}
                slotProps={{
                  day: (ownerState) => ({
                    today: ownerState.day.utc().format("YYYY-MM-DD") === originTodayDate,
                  }),
                  layout: {
                    sx: {
                      "& .MuiMultiSectionDigitalClockSection-root": {
                        scrollbarWidth: "none",
                        msOverflowStyle: "none",
                        "&::-webkit-scrollbar": {
                          display: "none",
                        },
                      },
                    },
                  },
                  textField: {
                    size: "small",
                    fullWidth: true,
                    onBlur: field.onBlur,
                    error: Boolean(errors.departure_local),
                    ...(errors.departure_local?.message !== undefined
                      ? { helperText: errors.departure_local.message }
                      : {}),
                    inputProps: {
                      "aria-label": "Departure date and origin local time",
                    },
                  },
                }}
              />
            )}
          />
        </Stack>

        <Controller
          name="load_weight_lb"
          control={control}
          render={({ field }) => (
            <TextField
              label="Cargo Load Weight"
              type="number"
              size="small"
              fullWidth
              value={field.value}
              onChange={(event) => field.onChange(Number(event.target.value))}
              error={Boolean(errors.load_weight_lb)}
              {...(errors.load_weight_lb?.message !== undefined
                ? { helperText: errors.load_weight_lb.message }
                : {})}
              slotProps={{
                input: {
                  endAdornment: <InputAdornment position="end">lb</InputAdornment>,
                },
              }}
            />
          )}
        />

        <IntervalToggleField control={control} />
        <TripModeSwitches control={control} />

        <Button type="submit" variant="contained" fullWidth disabled={isSubmitting}>
          {isSubmitting ? "Analyzing Routes..." : "Analyze Routes"}
        </Button>
      </Stack>
    </Paper>
  );
}
