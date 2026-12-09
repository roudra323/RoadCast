import { useCallback, useEffect, useRef, useState } from "react";
import { advancePlayback, type PlaybackWindow, playbackStartHour } from "@/utils/playbackMath";

export type PlaybackSpeed = 1 | 2;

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

/**
 * Trip playback driven by requestAnimationFrame and real elapsed time, so the truck glides at
 * display rate at one forecast hour per second (1x) on any device. Plays from departure through
 * arrival to the last forecast hour, so the regional weather keeps moving after the truck parks.
 */
export function usePlayback(playbackWindow: PlaybackWindow): PlaybackState {
  const [hourIndex, setHourIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  // Mirrors hourIndex for the frame loop; every setter below keeps the two in step.
  const hourRef = useRef(0);
  const { startHour, endHour } = playbackWindow;

  useEffect(() => {
    if (!isPlaying) return;
    const span = { startHour, endHour };
    let frameId = 0;
    let lastMs: number | null = null;
    const tick = (nowMs: number) => {
      const elapsedMs = lastMs === null ? 0 : nowMs - lastMs;
      lastMs = nowMs;
      const step = advancePlayback(hourRef.current, elapsedMs, span, speed);
      hourRef.current = step.hour;
      setHourIndex(step.hour);
      if (step.reachedEnd) {
        setIsPlaying(false);
        return;
      }
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isPlaying, speed, startHour, endHour]);

  const togglePlay = useCallback(() => {
    if (!isPlaying) {
      // Replaying from the last hour (or from before departure) restarts at departure.
      const from = playbackStartHour(hourRef.current, { startHour, endHour });
      hourRef.current = from;
      setHourIndex(from);
    }
    setIsPlaying(!isPlaying);
  }, [isPlaying, startHour, endHour]);

  const stopAt = useCallback((nextHour: number) => {
    setIsPlaying(false);
    hourRef.current = nextHour;
    setHourIndex(nextHour);
  }, []);

  const seek = useCallback((nextHour: number) => {
    hourRef.current = nextHour;
    setHourIndex(nextHour);
  }, []);

  const toggleSpeed = useCallback(() => setSpeed((prev) => (prev === 1 ? 2 : 1)), []);

  return { hourIndex, isPlaying, speed, seek, togglePlay, toggleSpeed, stopAt };
}
