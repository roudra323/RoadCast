import { pushToast } from "@/lib/toastStore";
import { describeError } from "@/utils/errorPresentation";

/** Turn a failed request into a toast, offering Retry only for transient failures. */
export function showErrorToast(error: unknown, retry?: () => void): void {
  const presentation = describeError(error);
  const waitHint =
    presentation.retryAfterSec !== null ? `Retry in ${presentation.retryAfterSec}s.` : null;
  const canRetry = presentation.retryable && retry !== undefined;
  pushToast({
    title: presentation.title,
    message: presentation.message,
    hint: [presentation.hint, waitHint].filter(Boolean).join(" ") || null,
    severity: presentation.severity,
    ...(canRetry ? { actionLabel: "Retry", onAction: retry } : {}),
  });
}
