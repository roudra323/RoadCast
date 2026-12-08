import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import CloseIcon from "@mui/icons-material/Close";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import { Box, Button, IconButton, Paper, Stack, Typography } from "@mui/material";
import { alpha, keyframes } from "@mui/material/styles";
import type { ReactNode } from "react";
import { DEFAULT_AUTO_HIDE_MS, type Toast, type ToastSeverity } from "@/lib/toastStore";

const slideIn = keyframes`
  from { opacity: 0; transform: translateX(24px) scale(0.98); }
  to { opacity: 1; transform: none; }
`;

const drain = keyframes`
  from { transform: scaleX(1); }
  to { transform: scaleX(0); }
`;

const ICONS: Readonly<Record<ToastSeverity, ReactNode>> = {
  error: <ErrorOutlineIcon fontSize="small" />,
  warning: <WarningAmberIcon fontSize="small" />,
  info: <InfoOutlinedIcon fontSize="small" />,
  success: <CheckCircleOutlineIcon fontSize="small" />,
};

export interface ToastCardProps {
  readonly toast: Toast;
  readonly onDismiss: (id: number) => void;
}

export function ToastCard({ toast, onDismiss }: ToastCardProps) {
  const autoHideMs = toast.autoHideMs === undefined ? DEFAULT_AUTO_HIDE_MS : toast.autoHideMs;
  const accent = `${toast.severity}.main`;

  return (
    <Paper
      role={toast.severity === "error" ? "alert" : "status"}
      elevation={6}
      sx={{
        position: "relative",
        overflow: "hidden",
        width: "100%",
        borderRadius: 2,
        borderLeft: 4,
        borderColor: accent,
        pointerEvents: "auto",
        animation: `${slideIn} 180ms ease-out`,
        // Hovering pauses the countdown so the user can finish reading.
        "&:hover .toast-countdown": { animationPlayState: "paused" },
        "@media (prefers-reduced-motion: reduce)": { animation: "none" },
      }}
    >
      <Stack direction="row" spacing={1.25} sx={{ p: 1.5, pr: 1 }}>
        <Box
          sx={(theme) => ({
            display: "grid",
            placeItems: "center",
            flexShrink: 0,
            width: 32,
            height: 32,
            borderRadius: "50%",
            color: theme.palette[toast.severity].main,
            bgcolor: alpha(theme.palette[toast.severity].main, 0.12),
          })}
        >
          {ICONS[toast.severity]}
        </Box>
        <Box sx={{ flexGrow: 1, minWidth: 0, pt: 0.25 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
            {toast.title}
          </Typography>
          <Typography variant="body2" sx={{ mt: 0.25, overflowWrap: "anywhere" }}>
            {toast.message}
          </Typography>
          {toast.hint ? (
            <Typography variant="caption" component="p" sx={{ mt: 0.5, color: "text.secondary" }}>
              {toast.hint}
            </Typography>
          ) : null}
          {toast.actionLabel && toast.onAction ? (
            <Button
              size="small"
              color={toast.severity}
              onClick={() => {
                toast.onAction?.();
                onDismiss(toast.id);
              }}
              sx={{ mt: 0.5, ml: -1, fontWeight: 700 }}
            >
              {toast.actionLabel}
            </Button>
          ) : null}
        </Box>
        <IconButton
          size="small"
          aria-label="Dismiss notification"
          onClick={() => onDismiss(toast.id)}
          sx={{ alignSelf: "flex-start", mt: -0.25 }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </Stack>
      {autoHideMs !== null ? (
        <Box
          key={toast.repeat}
          className="toast-countdown"
          onAnimationEnd={() => onDismiss(toast.id)}
          sx={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: 3,
            bgcolor: accent,
            opacity: 0.5,
            transformOrigin: "left",
            animation: `${drain} ${autoHideMs}ms linear forwards`,
          }}
        />
      ) : null}
    </Paper>
  );
}
