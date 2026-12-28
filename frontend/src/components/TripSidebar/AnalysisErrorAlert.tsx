import { Alert, AlertTitle, Button, Typography } from "@mui/material";
import { useEffect, useRef } from "react";
import type { ErrorPresentation } from "@/utils/errorPresentation";

export interface AnalysisErrorAlertProps {
  readonly error: ErrorPresentation;
  readonly onRetry: () => void;
}

/** Why the last analysis failed. Sits above the form and scrolls itself into view. */
export function AnalysisErrorAlert({ error, onRetry }: AnalysisErrorAlertProps) {
  const alertRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    alertRef.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  return (
    <Alert
      ref={alertRef}
      severity={error.severity}
      role="alert"
      action={
        error.retryable ? (
          <Button color="inherit" size="small" onClick={onRetry} sx={{ fontWeight: 700 }}>
            Retry
          </Button>
        ) : undefined
      }
    >
      <AlertTitle sx={{ mb: 0.25 }}>{error.title}</AlertTitle>
      {error.message}
      {error.hint ? (
        <Typography variant="caption" component="p" sx={{ mt: 0.5 }}>
          {error.hint}
        </Typography>
      ) : null}
    </Alert>
  );
}
