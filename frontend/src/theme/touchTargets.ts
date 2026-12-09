/** Touch-first devices (phones, tablets): fingers need ~44px targets. */
export const COARSE_POINTER = "@media (pointer: coarse)";
export const TOUCH_TARGET_PX = 44;

/** Grow a control to a 44px minimum on touch screens; mouse users keep the compact size. */
export const touchTargetSx = {
  [COARSE_POINTER]: { minWidth: TOUCH_TARGET_PX, minHeight: TOUCH_TARGET_PX },
} as const;

/**
 * Extend a small visual (map pill, chip) with an invisible hit area on touch screens, so the
 * map is not covered in oversized buttons. The element must not clip overflow.
 */
export const touchHitAreaSx = {
  position: "relative",
  [COARSE_POINTER]: {
    "&::after": { content: '""', position: "absolute", inset: "-10px -4px" },
  },
} as const;
