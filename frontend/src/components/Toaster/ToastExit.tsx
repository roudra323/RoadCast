import { Box, useMediaQuery } from "@mui/material";
import { useState, type ReactNode, type TransitionEvent } from "react";

/** Strong ease-out: fast start, gentle settle (shared by toast enter and exit). */
export const TOAST_EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const EXIT_MS = 200;

export interface ToastExitProps {
  readonly onExited: () => void;
  /** Gets a callback that starts the exit; the toast is removed once the exit finishes. */
  readonly children: (requestExit: () => void) => ReactNode;
}

/**
 * Fades a toast out and closes its height, so the toasts below slide up instead of jumping.
 * The gap lives inside the collapsing row, so it closes with the toast.
 */
export function ToastExit({ onExited, children }: ToastExitProps) {
  const [isLeaving, setIsLeaving] = useState(false);
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  const requestExit = () => {
    if (prefersReducedMotion) {
      onExited();
      return;
    }
    setIsLeaving(true);
  };

  const handleTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && event.propertyName === "grid-template-rows") {
      onExited();
    }
  };

  return (
    <Box
      onTransitionEnd={handleTransitionEnd}
      sx={{
        display: "grid",
        gridTemplateRows: isLeaving ? "0fr" : "1fr",
        opacity: isLeaving ? 0 : 1,
        transition: `grid-template-rows ${EXIT_MS}ms ${TOAST_EASE_OUT}, opacity ${EXIT_MS * 0.75}ms ease-out`,
      }}
    >
      {/* Clip only while closing so the card's shadow is not cut off at rest. */}
      <Box sx={{ minHeight: 0, overflow: isLeaving ? "hidden" : "visible" }}>
        <Box sx={{ pb: 1 }}>{children(requestExit)}</Box>
      </Box>
    </Box>
  );
}
