import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import { Box, Button, Stack, TextField, Typography } from "@mui/material";
import { useState } from "react";
import type { useTripDraftMutation } from "@/features/tripParse/tripParse.hook";
import type { TripDraft } from "@/features/tripParse/tripParse.schema";
import { touchTargetSx } from "@/theme/touchTargets";
import { MAX_AI_TEXT_CHARS, MIN_AI_TEXT_CHARS } from "@/utils/aiTextLimits";
import { describeError } from "@/utils/errorPresentation";
import { hasTripDraftValues } from "@/features/tripParse/tripDraft";

export interface TripTextFillProps {
  /** Owned by the form, which locks its fields while a draft is on the way. */
  readonly draftMutation: ReturnType<typeof useTripDraftMutation>;
  readonly disabled: boolean;
  /** Called only when the text held at least one usable value. */
  readonly onFill: (draft: TripDraft) => void;
}

/** Optional shortcut: describe the trip in words and let AI fill the form below for review. */
export function TripTextFill({ draftMutation, disabled, onFill }: TripTextFillProps) {
  const [text, setText] = useState("");
  const canFill = !disabled && !draftMutation.isPending && text.trim().length >= MIN_AI_TEXT_CHARS;
  const draft = draftMutation.data;

  const fillForm = () => {
    if (!canFill) return;
    draftMutation.mutate(text.trim(), {
      onSuccess: (result) => {
        if (hasTripDraftValues(result)) onFill(result);
      },
    });
  };

  return (
    <Stack spacing={1}>
      <TextField
        label="Describe your trip (optional)"
        placeholder="42,000 lb from Denver to Salt Lake City, tomorrow 6am"
        size="small"
        fullWidth
        multiline
        minRows={2}
        maxRows={4}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          // The old result or error no longer describes this text.
          if (!draftMutation.isPending) draftMutation.reset();
        }}
        onKeyDown={(event) => {
          // Enter fills the form; it must never submit the analysis. Skip IME confirmations.
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            fillForm();
          }
        }}
        slotProps={{
          inputLabel: { shrink: true },
          htmlInput: { maxLength: MAX_AI_TEXT_CHARS },
        }}
      />
      <Button
        type="button"
        variant="outlined"
        size="small"
        startIcon={<AutoAwesomeRoundedIcon />}
        disabled={!canFill}
        onClick={fillForm}
        sx={{ alignSelf: "flex-start", ...touchTargetSx }}
      >
        {draftMutation.isPending ? "Reading your trip..." : "Fill the form with AI"}
      </Button>
      <Box aria-live="polite">
        {draftMutation.isError ? (
          <Typography variant="caption" component="p" color="error">
            {describeError(draftMutation.error).message} You can still fill in the form yourself.
          </Typography>
        ) : null}
        {draft && hasTripDraftValues(draft) ? (
          <Typography variant="caption" component="p" sx={{ color: "text.secondary" }}>
            Form filled. Check every field before you analyze.
          </Typography>
        ) : null}
        {draft?.notes.map((note) => (
          <Typography key={note} variant="caption" component="p">
            {note}
          </Typography>
        ))}
      </Box>
    </Stack>
  );
}
