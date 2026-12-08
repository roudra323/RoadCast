import {
  FormControlLabel,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { Controller, type Control } from "react-hook-form";
import {
  INTERVAL_MILES_OPTIONS,
  type AnalyzeRouteRequest,
  type IntervalMiles,
} from "@/features/routes/routes.schema";

export interface LocationFieldProps {
  readonly name: "origin.label" | "destination.label";
  readonly label: string;
  readonly control: Control<AnalyzeRouteRequest>;
  readonly errorMessage: string | undefined;
  readonly fallbackHelperText?: string;
}

export function LocationField({
  name,
  label,
  control,
  errorMessage,
  fallbackHelperText,
}: LocationFieldProps) {
  const helperText = errorMessage ?? fallbackHelperText;
  return (
    <Controller
      name={name}
      control={control}
      render={({ field }) => (
        <TextField
          {...field}
          label={label}
          size="small"
          fullWidth
          error={Boolean(errorMessage)}
          {...(helperText !== undefined ? { helperText } : {})}
        />
      )}
    />
  );
}

export interface IntervalToggleFieldProps {
  readonly control: Control<AnalyzeRouteRequest>;
}

export function IntervalToggleField({ control }: IntervalToggleFieldProps) {
  return (
    <Stack spacing={0.5}>
      <Typography variant="caption" sx={{ fontWeight: 600, color: "text.secondary" }}>
        Checkpoint Sampling Interval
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
  readonly control: Control<AnalyzeRouteRequest>;
}

export function TripModeSwitches({ control }: TripModeSwitchesProps) {
  return (
    <Stack direction="row" sx={{ justifyContent: "space-between", flexWrap: "wrap" }}>
      <Controller
        name="apply_hos_breaks"
        control={control}
        render={({ field }) => (
          <FormControlLabel
            control={<Switch size="small" checked={field.value} onChange={field.onChange} />}
            label={<Typography variant="caption">FMCSA HOS Breaks</Typography>}
          />
        )}
      />
      <Controller
        name="demo_storm_mode"
        control={control}
        render={({ field }) => (
          <FormControlLabel
            control={
              <Switch
                size="small"
                color="warning"
                checked={field.value}
                onChange={field.onChange}
              />
            }
            label={<Typography variant="caption">Demo Storm Mode</Typography>}
          />
        )}
      />
    </Stack>
  );
}
