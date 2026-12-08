import { useEffect, useState } from "react";

const DEFAULT_DEBOUNCE_DELAY_MS = 300;

/**
 * Return a debounced copy of `value` that only updates after `delayMs`
 * of inactivity, canceling pending timers automatically on rapid changes.
 */
export function useDebounce<T>(value: T, delayMs: number = DEFAULT_DEBOUNCE_DELAY_MS): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    const timerId = window.setTimeout(() => {
      setDebouncedValue(value);
    }, delayMs);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [value, delayMs]);

  return debouncedValue;
}
