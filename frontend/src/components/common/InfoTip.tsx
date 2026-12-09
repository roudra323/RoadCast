import InfoRoundedIcon from "@mui/icons-material/InfoRounded";
import { IconButton, Tooltip, type TooltipProps } from "@mui/material";
import type { ReactNode } from "react";
import { touchHitAreaSx } from "@/theme/touchTargets";

export interface InfoTipProps {
  /** Accessible name of the button, phrased as the question it answers. */
  readonly label: string;
  /** Card content shown on hover, keyboard focus or tap. */
  readonly children: ReactNode;
  readonly placement?: TooltipProps["placement"];
  /** Icon colour; defaults to secondary text. */
  readonly color?: string;
}

/**
 * Small ⓘ button that opens a light explanation card. One component so every info tip in the
 * app has the same icon, size, card style and touch behaviour.
 */
export function InfoTip({ label, children, placement = "bottom-start", color }: InfoTipProps) {
  return (
    <Tooltip
      title={children}
      placement={placement}
      arrow
      describeChild
      // Taps open it at once on touch screens and keep it up long enough to read.
      enterTouchDelay={0}
      leaveTouchDelay={5000}
      slotProps={{
        tooltip: {
          sx: {
            bgcolor: "background.paper",
            color: "text.primary",
            border: 1,
            borderColor: "divider",
            borderRadius: 2,
            boxShadow: 4,
            p: 1.5,
            maxWidth: 280,
          },
        },
        arrow: {
          sx: { color: "background.paper", "&::before": { border: 1, borderColor: "divider" } },
        },
      }}
    >
      <IconButton
        size="small"
        aria-label={label}
        sx={{ p: 0.25, color: color ?? "text.secondary", ...touchHitAreaSx }}
      >
        <InfoRoundedIcon sx={{ fontSize: 17 }} />
      </IconButton>
    </Tooltip>
  );
}
