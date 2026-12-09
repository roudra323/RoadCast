import {
  Autocomplete,
  CircularProgress,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { type ReactNode, useState } from "react";
import { useController, type Control } from "react-hook-form";
import { useGeocodeQuery } from "@/features/geocode/geocode.hook";
import type { GeocodeMatch } from "@/features/geocode/geocode.schema";
import type { TripFormValues } from "@/features/routes/tripForm.schema";
import { useDebounce } from "@/hooks/useDebounce";
import { getTimeZoneAbbreviation } from "@/utils/formatTime";
import { isSamePlace, type PickedPlace, type PlacePoint } from "@/utils/tripConstraints";

export interface LocationFieldProps {
  readonly name: "origin" | "destination";
  readonly label: string;
  /** Start or end marker shown inside the field, so the pair reads as "from → to". */
  readonly leadingIcon: ReactNode;
  readonly control: Control<TripFormValues>;
  /** The other endpoint; suggestions within a mile of it are hidden (no zero-length trips). */
  readonly excludedPlace: PlacePoint | null;
  readonly errorMessage: string | undefined;
  /** Told when a place is picked or cleared, so the map can drop or lift its pin. */
  readonly onPlaceChange?: (place: PickedPlace | null) => void;
}

/** Place search box with debounced geocoding; hides suggestions too close to the other endpoint. */
export function LocationField({
  name,
  label,
  leadingIcon,
  control,
  excludedPlace,
  errorMessage,
  onPlaceChange,
}: LocationFieldProps) {
  const { field } = useController({ name, control });
  const [inputValue, setInputValue] = useState<string>(field.value.label);

  const debouncedInput = useDebounce(inputValue, 300);
  const isConfirmedSelection =
    field.value.label.trim().length > 0 && inputValue.trim() === field.value.label.trim();
  const activeSearchQuery = isConfirmedSelection ? "" : debouncedInput;

  const geocodeQuery = useGeocodeQuery(activeSearchQuery);
  const matches: readonly GeocodeMatch[] = geocodeQuery.data ?? [];
  const options = excludedPlace
    ? matches.filter((match) => !isSamePlace(match, excludedPlace))
    : matches;
  const otherEndpoint = name === "origin" ? "destination" : "origin";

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
        : matches.length > options.length
          ? `Same place as the ${otherEndpoint}; choose somewhere else`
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
        // Typing over a selected place clears the form value below; MUI answers that null value
        // with a "reset" to "", which would wipe the text being typed. Keep the user's text.
        if (reason === "reset" && newInputValue === "") {
          return;
        }
        setInputValue(newInputValue);
        if ((reason === "input" || reason === "clear") && field.value.label !== "") {
          field.onChange({
            ...field.value,
            label: "",
          });
          onPlaceChange?.(null);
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
          onPlaceChange?.({ label: selected.label, lat: selected.lat, lon: selected.lon });
        } else {
          setInputValue("");
          field.onChange({
            ...field.value,
            label: "",
          });
          onPlaceChange?.(null);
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
                {/* A short zone name ("MST") reads faster than the raw IANA id. */}
                Local time: {getTimeZoneAbbreviation(option.timezone)}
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
            // The leading icon keeps the label raised, so the empty field needs a prompt.
            placeholder={name === "origin" ? "Choose a starting point" : "Choose a destination"}
            size="small"
            onBlur={field.onBlur}
            // Lets react-hook-form focus this field when it is the first invalid one.
            inputRef={field.ref}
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
                startAdornment: <InputAdornment position="start">{leadingIcon}</InputAdornment>,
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
