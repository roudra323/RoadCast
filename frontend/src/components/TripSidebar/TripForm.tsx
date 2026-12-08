import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import { Button, Chip, InputAdornment, Paper, Stack, TextField, Typography } from "@mui/material";
import { zodResolver } from "@hookform/resolvers/zod";
import { DateTimePicker } from "@mui/x-date-pickers/DateTimePicker";
import { Controller, useForm } from "react-hook-form";
import {
  IntervalToggleField,
  LocationField,
  TripModeSwitches,
} from "@/components/TripSidebar/LocationField";
import {
  analyzeRouteRequestSchema,
  type AnalyzeRouteRequest,
} from "@/features/routes/routes.schema";
import {
  DEPARTURE_DISPLAY_FORMAT,
  formatDepartureLocal,
  getTimeZoneAbbreviation,
  parseDepartureLocal,
} from "@/utils/formatTime";

export interface TripFormProps {
  readonly isSubmitting: boolean;
  readonly onSubmitTrip: (payload: AnalyzeRouteRequest) => void;
}

const DEFAULT_FORM_VALUES: AnalyzeRouteRequest = {
  origin: {
    lat: 34.0522,
    lon: -118.2437,
    label: "Los Angeles, CA",
    timezone: "America/Los_Angeles",
  },
  destination: {
    lat: 39.7392,
    lon: -104.9903,
    label: "Denver, CO",
    timezone: "America/Denver",
  },
  departure_local: "2026-12-08T08:00",
  load_weight_lb: 42_000,
  interval_miles: 25,
  apply_hos_breaks: false,
  demo_storm_mode: false,
};

export function TripForm({ isSubmitting, onSubmitTrip }: TripFormProps) {
  const {
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<AnalyzeRouteRequest>({
    resolver: zodResolver(analyzeRouteRequestSchema),
    defaultValues: DEFAULT_FORM_VALUES,
  });

  const originTz = watch("origin.timezone") ?? "America/Los_Angeles";
  const departureLocal = watch("departure_local");
  const originTzBadge = getTimeZoneAbbreviation(originTz, departureLocal);

  return (
    <Paper component="form" onSubmit={handleSubmit(onSubmitTrip)} sx={{ p: 2 }}>
      <Stack spacing={2}>
        <LocationField
          name="origin.label"
          label="Origin"
          control={control}
          errorMessage={errors.origin?.label?.message}
          fallbackHelperText="Autocomplete wiring ready"
        />

        <LocationField
          name="destination.label"
          label="Destination"
          control={control}
          errorMessage={errors.destination?.label?.message}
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
                format={DEPARTURE_DISPLAY_FORMAT}
                ampm
                timeSteps={{ minutes: 5 }}
                slots={{
                  openPickerIcon: CalendarMonthOutlinedIcon,
                }}
                slotProps={{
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
