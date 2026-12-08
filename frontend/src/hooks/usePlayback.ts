import { useEffect, useState } from "react";
import { HEATMAP_LAST_HOUR_INDEX } from "@/utils/routeComparison";

export type PlaybackSpeed = 1 | 2;

/** Frame cadence for timeline playback; weather paint only changes on whole-hour boundaries. */
const PLAYBACK_TICK_MS = 50;
/** Forecast hours advanced per second at 1x (full 48h sweep in ~17 s). */
const HOURS_PER_SECOND_AT_1X = 2.85;

export interface PlaybackState {
  readonly hourIndex: number;
  readonly isPlaying: boolean;
  readonly speed: PlaybackSpeed;
  readonly seek: (nextHour: number) => void;
  readonly togglePlay: () => void;
  readonly toggleSpeed: () => void;
  /** Pause playback and jump to an hour (used when a new trip loads or a hazard is focused). */
  readonly stopAt: (nextHour: number) => void;
}

/** 0–48h timeline playback with fractional hours so the truck glides instead of jumping. */
export function usePlayback(): PlaybackState {
  const [hourIndex, setHourIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);

  useEffect(() => {
    if (!isPlaying) {
      return;
    }
    const stepHours = (HOURS_PER_SECOND_AT_1X * speed * PLAYBACK_TICK_MS) / 1000;
    const timerId = window.setInterval(() => {
      setHourIndex((prev) =>
        prev >= HEATMAP_LAST_HOUR_INDEX ? 0 : Math.min(HEATMAP_LAST_HOUR_INDEX, prev + stepHours),
      );
    }, PLAYBACK_TICK_MS);
    return () => window.clearInterval(timerId);
  }, [isPlaying, speed]);

  return {
    hourIndex,
    isPlaying,
    speed,
    seek: setHourIndex,
    togglePlay: () => setIsPlaying((prev) => !prev),
    toggleSpeed: () => setSpeed((prev) => (prev === 1 ? 2 : 1)),
    stopAt: (nextHour: number) => {
      setIsPlaying(false);
      setHourIndex(nextHour);
    },
  };
}
