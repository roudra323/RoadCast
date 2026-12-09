import {
  FormControlLabel,
  Stack,
  Switch,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { Controller, type Control } from "react-hook-form";
import { INTERVAL_MILES_OPTIONS, type IntervalMiles } from "@/features/routes/routes.schema";
import type { TripFormValues } from "@/features/routes/tripForm.schema";

export interface IntervalToggleFieldProps {
  readonly control: Control<TripFormValues>;
}

/** Checkpoint interval picker: 10, 25 or 50 miles between weather checks. */
export function IntervalToggleField({ control }: IntervalToggleFieldProps) {
  return (
    <Stack spacing={0.5}>
      <Typography variant="caption" sx={{ fontWeight: 600, color: "text.secondary" }}>
        Checkpoint interval
      </Typography>
      <Typography variant="caption" sx={{ color: "text.secondary" }}>
        How often to check the weather along the route. Shorter catches more local storms.
      </Typography>
      <Controller
        name="interval_miles"
        control={control}
        render={({ field }) => (
          <ToggleButtonGroup
            exclusive
            fullWidth
            size="small"
            value={field.value}
            onChange={(_event, nextValue: IntervalMiles | null) => {
              if (nextValue !== null) {
                field.onChange(nextValue);
              }
            }}
            aria-label="Checkpoint sampling interval in miles"
          >
            {INTERVAL_MILES_OPTIONS.map((miles) => (
              <ToggleButton key={miles} value={miles}>
                {miles} mi
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        )}
      />
    </Stack>
  );
}

export interface TripModeSwitchesProps {
  readonly control: Control<TripFormValues>;
}

/** Switches for FMCSA hours-of-service breaks and demo storm mode. */
export function TripModeSwitches({ control }: TripModeSwitchesProps) {
  return (
    <Stack spacing={1}>
      <Controller
        name="apply_hos_breaks"
        control={control}
        render={({ field }) => (
          <FormControlLabel
            sx={{ alignItems: "flex-start", mr: 0 }}
            control={<Switch size="small" checked={field.value} onChange={field.onChange} />}
            label={
              <SwitchLabel
                title="FMCSA HOS breaks"
                description="Adds the required 30-minute and 10-hour rest stops to arrival times."
              />
            }
          />
        )}
      />
      <Controller
        name="demo_storm_mode"
        control={control}
        render={({ field }) => (
          <FormControlLabel
            sx={{ alignItems: "flex-start", mr: 0 }}
            control={
              <Switch
                size="small"
                color="warning"
                checked={field.value}
                onChange={field.onChange}
              />
            }
            label={
              <SwitchLabel
                title="Demo storm mode (testing)"
                description="Adds a made-up storm so you can see warnings. Not real weather."
              />
            }
          />
        )}
      />
    </Stack>
  );
}

/** Switch label with a bold title and a one-line description. */
function SwitchLabel({
  title,
  description,
}: {
  readonly title: string;
  readonly description: string;
}) {
  return (
    <Stack sx={{ pt: 0.25 }}>
      <Typography variant="caption" sx={{ fontWeight: 600 }}>
        {title}
      </Typography>
      <Typography variant="caption" sx={{ color: "text.secondary" }}>
        {description}
      </Typography>
    </Stack>
  );
}
