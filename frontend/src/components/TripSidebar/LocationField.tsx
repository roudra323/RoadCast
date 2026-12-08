import { Autocomplete, CircularProgress, Stack, TextField, Typography } from "@mui/material";
import { useState } from "react";
import { useController, type Control } from "react-hook-form";
import { useGeocodeQuery } from "@/features/geocode/geocode.hook";
import type { GeocodeMatch } from "@/features/geocode/geocode.schema";
import type { AnalyzeRouteRequest } from "@/features/routes/routes.schema";
import { useDebounce } from "@/hooks/useDebounce";

export interface LocationFieldProps {
  readonly name: "origin" | "destination";
  readonly label: string;
  readonly control: Control<AnalyzeRouteRequest>;
  readonly errorMessage: string | undefined;
}

export function LocationField({ name, label, control, errorMessage }: LocationFieldProps) {
  const { field } = useController({ name, control });
  const [inputValue, setInputValue] = useState<string>(field.value.label);

  const debouncedInput = useDebounce(inputValue, 300);
  const isConfirmedSelection =
    field.value.label.trim().length > 0 && inputValue.trim() === field.value.label.trim();
  const activeSearchQuery = isConfirmedSelection ? "" : debouncedInput;

  const geocodeQuery = useGeocodeQuery(activeSearchQuery);
  const options: readonly GeocodeMatch[] = geocodeQuery.data ?? [];

  const selectedValue: GeocodeMatch | null =
    field.value.label.trim().length > 0
      ? {
          label: field.value.label,
          lat: field.value.lat,
          lon: field.value.lon,
          timezone: field.value.timezone ?? "UTC",
        }
      : null;

  const noOptionsText =
    inputValue.trim().length < 3
      ? "Type at least 3 characters..."
      : geocodeQuery.isError
        ? "Location search unavailable"
        : "No matching locations";

  return (
    <Autocomplete<GeocodeMatch, false, false, false>
      options={options}
      filterOptions={(items) => items}
      getOptionLabel={(option) => option.label}
      isOptionEqualToValue={(option, value) =>
        option.label === value.label && option.lat === value.lat && option.lon === value.lon
      }
      value={selectedValue}
      inputValue={inputValue}
      loading={geocodeQuery.isFetching}
      noOptionsText={noOptionsText}
      onInputChange={(_event, newInputValue, reason) => {
        setInputValue(newInputValue);
        if ((reason === "input" || reason === "clear") && field.value.label !== "") {
          field.onChange({
            ...field.value,
            label: "",
          });
        }
      }}
      onChange={(_event, selected) => {
        if (selected) {
          setInputValue(selected.label);
          field.onChange({
            label: selected.label,
            lat: selected.lat,
            lon: selected.lon,
            timezone: selected.timezone,
          });
        } else {
          setInputValue("");
          field.onChange({
            ...field.value,
            label: "",
          });
        }
      }}
      renderOption={(props, option) => {
        const { key, ...optionProps } = props;
        void key;
        return (
          <li
            key={`${option.lat.toFixed(4)},${option.lon.toFixed(4)},${option.label}`}
            {...optionProps}
          >
            <Stack sx={{ py: 0.25 }}>
              <Typography variant="body2">{option.label}</Typography>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {option.timezone}
              </Typography>
            </Stack>
          </li>
        );
      }}
      renderInput={(params) => {
        const { className: labelClassName, ...restLabelProps } = params.InputLabelProps;
        return (
          <TextField
            id={params.id}
            disabled={params.disabled}
            fullWidth={params.fullWidth}
            label={label}
            size="small"
            onBlur={field.onBlur}
            error={Boolean(errorMessage)}
            {...(errorMessage !== undefined ? { helperText: errorMessage } : {})}
            slotProps={{
              inputLabel: {
                ...restLabelProps,
                ...(labelClassName !== undefined ? { className: labelClassName } : {}),
              },
              htmlInput: params.inputProps,
              input: {
                ...params.InputProps,
                endAdornment: (
                  <>
                    {geocodeQuery.isFetching ? (
                      <CircularProgress color="inherit" size={16} />
                    ) : null}
                    {params.InputProps.endAdornment}
                  </>
                ),
              },
            }}
          />
        );
      }}
    />
  );
}
