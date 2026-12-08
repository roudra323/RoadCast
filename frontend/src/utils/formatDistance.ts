const WHOLE_MILES_FORMAT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** `1000.0` -> `"1,000"` (mile-marker style, no unit). */
export function formatMileMarker(mileMarker: number): string {
  return WHOLE_MILES_FORMAT.format(Math.round(mileMarker));
}

/** `1239.16` -> `"1,239 mi"`. */
export function formatMiles(distanceMiles: number): string {
  return `${formatMileMarker(distanceMiles)} mi`;
}

/** `329.4` -> `"+329 mi"`, `-12` -> `"−12 mi"` (true minus sign), `0` -> `"±0 mi"`. */
export function formatSignedMiles(deltaMiles: number): string {
  const rounded = Math.round(deltaMiles);
  if (rounded === 0) {
    return "±0 mi";
  }
  const sign = rounded > 0 ? "+" : "−";
  return `${sign}${WHOLE_MILES_FORMAT.format(Math.abs(rounded))} mi`;
}
