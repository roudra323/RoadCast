import { useMediaQuery } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import { easeHeadingDeg, shortestTurnDeg } from "@/utils/routeGeometry";

/** Closes ~63% of a turn every 50 ms, so a turn has mostly settled within about 150 ms. */
const HEADING_EASE_TIME_CONSTANT_MS = 50;
/** Once this close, jump to the target and stop the animation frames. */
const HEADING_SNAP_DEG = 0.5;

/**
 * The truck heading to draw: it turns smoothly toward `targetDeg` instead of snapping, so
 * frame-to-frame jumps during playback (or a slider scrub while paused) read as a turn.
 * With reduced motion, or when there is no truck, it follows the target directly.
 */
export function useEasedHeading(targetDeg: number | null): number | null {
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [shownDeg, setShownDeg] = useState<number | null>(targetDeg);
  // Latest drawn heading, read by the frame loop without restarting it on every render.
  const shownRef = useRef<number | null>(targetDeg);

  useEffect(() => {
    let frame = 0;
    let lastMs = performance.now();
    const step = (nowMs: number) => {
      const current = shownRef.current;
      const done =
        targetDeg === null ||
        current === null ||
        reduceMotion ||
        Math.abs(shortestTurnDeg(current, targetDeg)) < HEADING_SNAP_DEG;
      const next =
        done || current === null || targetDeg === null
          ? targetDeg
          : easeHeadingDeg(current, targetDeg, nowMs - lastMs, HEADING_EASE_TIME_CONSTANT_MS);
      lastMs = nowMs;
      shownRef.current = next;
      setShownDeg(next);
      if (!done) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [targetDeg, reduceMotion]);

  return targetDeg === null ? null : (shownDeg ?? targetDeg);
}
