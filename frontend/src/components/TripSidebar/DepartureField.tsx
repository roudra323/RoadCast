import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import { Chip, Stack, Typography } from "@mui/material";
import { DateTimePicker } from "@mui/x-date-pickers/DateTimePicker";
import { useController, type Control } from "react-hook-form";
import type { TripFormValues } from "@/features/routes/tripForm.schema";
import {
  DEPARTURE_DISPLAY_FORMAT,
  formatDepartureLocal,
  getTimeZoneAbbreviation,
  parseDepartureLocal,
} from "@/utils/formatTime";
import { getDepartureWindow } from "@/utils/tripConstraints";

export interface DepartureFieldProps {
  readonly control: Control<TripFormValues>;
  /** IANA zone of the chosen origin; null until an origin is picked. */
  readonly originTz: string | null;
  readonly errorMessage: string | undefined;
}

const HIDDEN_SCROLLBAR_SX = {
  "& .MuiMultiSectionDigitalClockSection-root": {
    scrollbarWidth: "none",
    msOverflowStyle: "none",
    "&::-webkit-scrollbar": { display: "none" },
  },
} as const;

export function DepartureField({ control, originTz, errorMessage }: DepartureFieldProps) {
  const { field } = useController({ name: "departure_local", control });
  // Pickers run in "UTC" mode as a carrier for raw origin wall clocks (see parseDepartureLocal).
  const departureWindow = originTz ? getDepartureWindow(originTz) : null;
  const earliest = departureWindow ? parseDepartureLocal(departureWindow.earliestLocal) : null;
  const latest = departureWindow ? parseDepartureLocal(departureWindow.latestLocal) : null;
  const originTodayDate = departureWindow?.earliestLocal.slice(0, 10) ?? null;
  const helperText =
    errorMessage ??
    (originTz ? undefined : "Choose an origin first; departure uses its local time.");

  return (
    <Stack spacing={0.75}>
      <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
        <Typography variant="caption" sx={{ fontWeight: 600, color: "text.secondary" }}>
          Departure (Origin Local Time)
        </Typography>
        {originTz ? (
          <Chip
            size="small"
            variant="outlined"
            label={`Origin: ${getTimeZoneAbbreviation(originTz, field.value || undefined)}`}
          />
        ) : null}
      </Stack>
      <DateTimePicker
        value={parseDepartureLocal(field.value)}
        onChange={(value) => field.onChange(formatDepartureLocal(value))}
        timezone="UTC"
        disabled={!originTz}
        {...(earliest ? { minDateTime: earliest, referenceDate: earliest } : {})}
        {...(latest ? { maxDateTime: latest } : {})}
        format={DEPARTURE_DISPLAY_FORMAT}
        ampm
        timeSteps={{ minutes: 5 }}
        slots={{ openPickerIcon: CalendarMonthOutlinedIcon }}
        slotProps={{
          day: (ownerState) => ({
            today: ownerState.day.utc().format("YYYY-MM-DD") === originTodayDate,
          }),
          layout: { sx: HIDDEN_SCROLLBAR_SX },
          textField: {
            size: "small",
            fullWidth: true,
            onBlur: field.onBlur,
            error: Boolean(errorMessage),
            ...(helperText !== undefined ? { helperText } : {}),
            inputProps: { "aria-label": "Departure date and origin local time" },
          },
        }}
      />
    </Stack>
  );
}
