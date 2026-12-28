import PlaceRoundedIcon from "@mui/icons-material/PlaceRounded";
import TripOriginRoundedIcon from "@mui/icons-material/TripOriginRounded";
import { Box, Button, InputAdornment, Stack, TextField } from "@mui/material";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { DepartureField } from "@/components/TripSidebar/DepartureField";
import { LocationField } from "@/components/TripSidebar/LocationField";
import { IntervalToggleField, TripModeSwitches } from "@/components/TripSidebar/TripOptionFields";
import { TripTextFill } from "@/components/TripSidebar/TripTextFill";
import { MAX_LOAD_WEIGHT_LB, type AnalyzeRouteRequest } from "@/features/routes/routes.schema";
import {
  EMPTY_TRIP_FORM,
  tripFormSchema,
  type TripFormValues,
} from "@/features/routes/tripForm.schema";
import { useTripDraftMutation } from "@/features/tripParse/tripParse.hook";
import type { TripDraft } from "@/features/tripParse/tripParse.schema";
import { normalizeIanaTimeZone } from "@/utils/formatTime";
import type { PickedPlace } from "@/utils/tripConstraints";
import { applyTripDraft } from "@/features/tripParse/tripDraft";

export interface TripFormProps {
  /** Last analyzed trip; seeds the form so a remount keeps what the user entered. */
  readonly initialTrip: AnalyzeRouteRequest | null;
  readonly isSubmitting: boolean;
  readonly onSubmitTrip: (payload: AnalyzeRouteRequest) => void;
  readonly onPlaceChange?: (role: "origin" | "destination", place: PickedPlace | null) => void;
}

/** Trip planner form: origin, destination, departure, cargo weight, interval and options, validated with Zod. */
export function TripForm({
  initialTrip,
  isSubmitting,
  onSubmitTrip,
  onPlaceChange,
}: TripFormProps) {
  // No prefilled trip: the user picks every place, time and weight themselves.
  const [defaultValues] = useState<TripFormValues>(() => initialTrip ?? EMPTY_TRIP_FORM);
  const {
    control,
    getValues,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<TripFormValues>({
    resolver: zodResolver(tripFormSchema),
    defaultValues,
  });

  // Changes when AI fills the form; remounts the place boxes, which keep their own typed text.
  const [fillCount, setFillCount] = useState(0);
  const draftMutation = useTripDraftMutation();
  const isFilling = draftMutation.isPending;

  const fillFromDraft = (draft: TripDraft) => {
    reset(applyTripDraft(draft, getValues()));
    setFillCount((count) => count + 1);
    onPlaceChange?.("origin", draft.origin);
    onPlaceChange?.("destination", draft.destination);
  };

  const origin = watch("origin");
  const destination = watch("destination");
  const originTz =
    origin.label.trim() && origin.timezone ? normalizeIanaTimeZone(origin.timezone) : null;

  return (
    <Box
      component="form"
      // Our Zod messages replace the browser's native min/max tooltips.
      noValidate
      onSubmit={handleSubmit((values) => {
        // The resolver already validated `values`; parsing again yields the strict request type.
        onSubmitTrip(tripFormSchema.parse(values));
        draftMutation.reset();
      })}
    >
      <Stack spacing={2}>
        <TripTextFill
          draftMutation={draftMutation}
          disabled={isSubmitting}
          onFill={fillFromDraft}
        />
      </Stack>

      {/* Locked while AI fills the form, so its answer can never overwrite a newer edit. */}
      <Stack
        component="fieldset"
        disabled={isFilling}
        spacing={2}
        sx={{ border: 0, m: 0, mt: 2, p: 0, minWidth: 0, opacity: isFilling ? 0.6 : 1 }}
      >
        <LocationField
          key={`origin-${fillCount}`}
          name="origin"
          label="Origin"
          leadingIcon={
            <TripOriginRoundedIcon sx={{ fontSize: 16, mx: "2px", color: "text.secondary" }} />
          }
          control={control}
          excludedPlace={destination.label.trim() ? destination : null}
          errorMessage={errors.origin?.label?.message ?? errors.origin?.message}
          onPlaceChange={(place) => onPlaceChange?.("origin", place)}
        />

        <LocationField
          key={`destination-${fillCount}`}
          name="destination"
          label="Destination"
          leadingIcon={<PlaceRoundedIcon sx={{ fontSize: 20, color: "primary.main" }} />}
          control={control}
          excludedPlace={origin.label.trim() ? origin : null}
          errorMessage={errors.destination?.label?.message ?? errors.destination?.message}
          onPlaceChange={(place) => onPlaceChange?.("destination", place)}
        />

        <DepartureField
          control={control}
          originTz={originTz}
          errorMessage={errors.departure_local?.message}
        />

        <Controller
          name="load_weight_lb"
          control={control}
          render={({ field }) => (
            <TextField
              label="Cargo weight"
              type="number"
              size="small"
              fullWidth
              placeholder="Enter weight, e.g. 42000"
              value={field.value ?? ""}
              onChange={(event) =>
                field.onChange(event.target.value === "" ? null : Number(event.target.value))
              }
              onBlur={field.onBlur}
              inputRef={field.ref}
              error={Boolean(errors.load_weight_lb)}
              helperText={
                errors.load_weight_lb?.message ??
                `Cargo only, 0–${MAX_LOAD_WEIGHT_LB.toLocaleString("en-US")} lb.`
              }
              slotProps={{
                // Same pattern as the other fields: label always raised, grey prompt inside.
                inputLabel: { shrink: true },
                input: {
                  endAdornment: <InputAdornment position="end">lb</InputAdornment>,
                },
                htmlInput: { min: 0, max: MAX_LOAD_WEIGHT_LB, step: 1, inputMode: "numeric" },
              }}
            />
          )}
        />

        <IntervalToggleField control={control} />
        <TripModeSwitches control={control} />

        <Button type="submit" variant="contained" fullWidth disabled={isSubmitting || isFilling}>
          {isSubmitting ? "Analyzing Routes..." : "Analyze Routes"}
        </Button>
      </Stack>
    </Box>
  );
}
