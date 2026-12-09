import CalendarMonthRoundedIcon from "@mui/icons-material/CalendarMonthRounded";
import { Stack, Typography } from "@mui/material";
import { DateTimePicker } from "@mui/x-date-pickers/DateTimePicker";
import { renderTimeViewClock } from "@mui/x-date-pickers/timeViewRenderers";
import { useController, type Control } from "react-hook-form";
import { InfoTip } from "@/components/common/InfoTip";
import type { TripFormValues } from "@/features/routes/tripForm.schema";
import {
  DEPARTURE_DISPLAY_FORMAT,
  formatDepartureLocal,
  getTimeZoneAbbreviation,
  parseDepartureLocal,
} from "@/utils/formatTime";
import { getDepartureWindow, MAX_DEPARTURE_HORIZON_DAYS } from "@/utils/tripConstraints";

export interface DepartureFieldProps {
  readonly control: Control<TripFormValues>;
  /** IANA zone of the chosen origin; null until an origin is picked. */
  readonly originTz: string | null;
  readonly errorMessage: string | undefined;
}

// Clock faces instead of the desktop default's scrolling hour, minute and AM/PM lists: every
// choice is visible at once, AM/PM are two buttons, and phones already use the same clock.
const NO_SCROLL_TIME_VIEWS = {
  hours: renderTimeViewClock,
  minutes: renderTimeViewClock,
} as const;

const PICKER_OPEN_STEP_MIN = 15;

/** Departure date-time picker in the origin's local clock, limited to now through the next 7 days. */
export function DepartureField({ control, originTz, errorMessage }: DepartureFieldProps) {
  const { field } = useController({ name: "departure_local", control });
  // Pickers run in "UTC" mode as a carrier for raw origin wall clocks (see parseDepartureLocal).
  const departureWindow = originTz ? getDepartureWindow(originTz) : null;
  const earliest = departureWindow ? parseDepartureLocal(departureWindow.earliestLocal) : null;
  const latest = departureWindow ? parseDepartureLocal(departureWindow.latestLocal) : null;
  // The picker opens on the next quarter hour instead of an odd minute like 09:07.
  const openAt = earliest
    ? earliest.add(
        (PICKER_OPEN_STEP_MIN - (earliest.minute() % PICKER_OPEN_STEP_MIN)) % PICKER_OPEN_STEP_MIN,
        "minute",
      )
    : null;
  const originTodayDate = departureWindow?.earliestLocal.slice(0, 10) ?? null;
  const tzAbbr = originTz ? getTimeZoneAbbreviation(originTz, field.value || undefined) : null;
  const helperText =
    errorMessage ??
    (originTz && tzAbbr ? (
      <Stack component="span" direction="row" sx={{ alignItems: "center", gap: 0.25 }}>
        In {tzAbbr}, the origin&apos;s local time
        <InfoTip label="What departure time means">
          <DepartureTimeCard tzAbbr={tzAbbr} originTz={originTz} />
        </InfoTip>
      </Stack>
    ) : (
      "Choose an origin first; departure uses its local time."
    ));

  return (
    <DateTimePicker
      label="Departure time"
      value={parseDepartureLocal(field.value)}
      onChange={(value) => field.onChange(formatDepartureLocal(value))}
      timezone="UTC"
      disabled={!originTz}
      {...(earliest ? { minDateTime: earliest } : {})}
      {...(openAt ? { referenceDate: openAt } : {})}
      {...(latest ? { maxDateTime: latest } : {})}
      format={DEPARTURE_DISPLAY_FORMAT}
      ampm
      timeSteps={{ minutes: 5 }}
      viewRenderers={NO_SCROLL_TIME_VIEWS}
      slots={{ openPickerIcon: CalendarMonthRoundedIcon }}
      slotProps={{
        day: (ownerState) => ({
          today: ownerState.day.utc().format("YYYY-MM-DD") === originTodayDate,
        }),
        textField: {
          size: "small",
          fullWidth: true,
          onBlur: field.onBlur,
          // Lets react-hook-form focus this field when it is the first invalid one.
          inputRef: field.ref,
          error: Boolean(errorMessage),
          helperText,
          // Same pattern as the other fields: label always raised, grey prompt inside.
          // The picker reads the older InputLabelProps, not slotProps.inputLabel.
          InputLabelProps: { shrink: true },
          placeholder: "Choose date and time",
          // The "choose an origin first" hint must stay readable while the field is disabled.
          sx: { "& .MuiFormHelperText-root.Mui-disabled": { color: "text.secondary" } },
        },
      }}
    />
  );
}

/** Explains that departure is entered on the origin's clock, and the allowed window. */
function DepartureTimeCard({
  tzAbbr,
  originTz,
}: {
  readonly tzAbbr: string;
  readonly originTz: string;
}) {
  return (
    <Stack spacing={0.75}>
      <Typography variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
        Departure time
      </Typography>
      <Typography variant="caption" sx={{ lineHeight: 1.45 }}>
        Enter the time on the clock at the origin ({tzAbbr}, {originTz}), not the time where you are
        now.
      </Typography>
      <Typography variant="caption" sx={{ color: "text.secondary", lineHeight: 1.45 }}>
        Arrival and checkpoint times are shown in each place&apos;s own local time. You can leave
        from now up to {MAX_DEPARTURE_HORIZON_DAYS} days ahead, the limit of the weather forecast.
      </Typography>
    </Stack>
  );
}
