import { Stack } from "@mui/material";
import { useSyncExternalStore } from "react";
import { dismissToast, getToastSnapshot, subscribeToasts } from "@/lib/toastStore";
import { ToastCard } from "./ToastCard";
import { ToastExit } from "./ToastExit";

/** Fixed stack of app-wide notifications, fed by `pushToast` / `showErrorToast`. */
export function Toaster() {
  const toasts = useSyncExternalStore(subscribeToasts, getToastSnapshot);
  if (toasts.length === 0) return null;

  return (
    <Stack
      component="section"
      aria-label="Notifications"
      aria-live="polite"
      // Each toast carries its own gap (see ToastExit) so the gap closes with it.
      sx={(theme) => ({
        position: "fixed",
        zIndex: theme.zIndex.snackbar,
        pointerEvents: "none",
        top: { xs: 64, md: 16 },
        right: { xs: 12, md: 16 },
        left: { xs: 12, md: "auto" },
        width: { md: 380 },
      })}
    >
      {toasts.map((toast) => (
        <ToastExit key={toast.id} onExited={() => dismissToast(toast.id)}>
          {(requestExit) => <ToastCard toast={toast} onDismiss={requestExit} />}
        </ToastExit>
      ))}
    </Stack>
  );
}
