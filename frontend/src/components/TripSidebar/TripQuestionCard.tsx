import SendRoundedIcon from "@mui/icons-material/SendRounded";
import {
  Box,
  Button,
  Chip,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { AiCard, AiTextSkeleton } from "@/components/TripSidebar/AiCard";
import { useTripAnswerQuery } from "@/features/ask/ask.hook";
import { touchTargetSx } from "@/theme/touchTargets";
import { MAX_AI_TEXT_CHARS, MIN_AI_TEXT_CHARS } from "@/utils/aiTextLimits";
import { describeError } from "@/utils/errorPresentation";

export interface TripQuestionCardProps {
  /** Render with `key={analysisId}` so a new analysis starts with an empty card. */
  readonly analysisId: string;
}

const SUGGESTED_QUESTIONS = ["Where is the wind worst?", "Why is route #1 recommended?"] as const;

/** One question at a time about the analyzed trip, answered from RoadCast's own results. */
export function TripQuestionCard({ analysisId }: TripQuestionCardProps) {
  const [text, setText] = useState("");
  const [question, setQuestion] = useState<string | null>(null);
  const answerQuery = useTripAnswerQuery(analysisId, question);
  const canAsk = !answerQuery.isFetching && text.trim().length >= MIN_AI_TEXT_CHARS;

  const ask = (nextQuestion: string) => {
    // The same question after a failure needs an explicit new attempt.
    if (nextQuestion === question && answerQuery.isError) void answerQuery.refetch();
    setQuestion(nextQuestion);
    setText("");
  };

  return (
    <AiCard title="Ask about this trip">
      <Box
        component="form"
        onSubmit={(event) => {
          event.preventDefault();
          if (canAsk) ask(text.trim());
        }}
      >
        <TextField
          size="small"
          fullWidth
          placeholder="Ask about routes, times or weather"
          value={text}
          onChange={(event) => setText(event.target.value)}
          slotProps={{
            htmlInput: { maxLength: MAX_AI_TEXT_CHARS, "aria-label": "Your question" },
            input: {
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton
                    type="submit"
                    edge="end"
                    disabled={!canAsk}
                    aria-label="Ask"
                    sx={touchTargetSx}
                  >
                    <SendRoundedIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ),
            },
          }}
        />
      </Box>

      <Stack direction="row" useFlexGap spacing={0.75} sx={{ flexWrap: "wrap" }}>
        {SUGGESTED_QUESTIONS.map((suggestion) => (
          <Chip
            key={suggestion}
            label={suggestion}
            size="small"
            variant="outlined"
            onClick={() => ask(suggestion)}
            sx={touchTargetSx}
          />
        ))}
      </Stack>

      <Box aria-live="polite" aria-busy={answerQuery.isFetching}>
        {question === null ? null : (
          <>
            <Typography variant="subtitle2" component="p" sx={{ overflowWrap: "anywhere" }}>
              {question}
            </Typography>
            <AnswerBody query={answerQuery} />
          </>
        )}
      </Box>
    </AiCard>
  );
}

interface AnswerBodyProps {
  readonly query: ReturnType<typeof useTripAnswerQuery>;
}

/** The answer to the current question: loading, failed with a retry, or written. */
function AnswerBody({ query }: AnswerBodyProps) {
  if (query.isFetching) return <AiTextSkeleton lineWidths={["100%", "70%"]} />;
  if (query.isError) {
    const error = describeError(query.error);
    return (
      <>
        <Typography variant="body2" color="error">
          {error.message}
        </Typography>
        {error.retryable ? (
          <Button size="small" onClick={() => void query.refetch()} sx={touchTargetSx}>
            Try again
          </Button>
        ) : null}
      </>
    );
  }
  if (!query.data) return null;
  return (
    <>
      <Typography variant="body2" sx={{ color: "text.secondary" }}>
        {query.data.answer}
      </Typography>
      {query.data.covered ? (
        <Typography variant="caption" sx={{ color: "text.secondary" }}>
          Written by AI. Check the route cards and map for exact figures.
        </Typography>
      ) : null}
    </>
  );
}
