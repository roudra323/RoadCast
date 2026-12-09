/** `[lon, lat]` pair in GeoJSON axis order. */
export type LonLat = readonly [number, number];

/** Display polyline with precomputed cumulative arc length for O(log n) along-route lookups. */
export interface PolylineMeasure {
  readonly coords: readonly LonLat[];
  readonly cumulativeKm: readonly number[];
  readonly totalKm: number;
}

const EARTH_RADIUS_KM = 6371.0088;

/** Degrees to radians. */
function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Great-circle distance between two `[lon, lat]` points in kilometers. */
export function haversineKm(a: LonLat, b: LonLat): number {
  const dLat = toRadians(b[1] - a[1]);
  const dLon = toRadians(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a[1])) * Math.cos(toRadians(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Measure a polyline once per route so per-frame truck lookups never re-walk every vertex. */
export function measurePolyline(coords: readonly LonLat[]): PolylineMeasure {
  const cumulativeKm: number[] = [];
  let runningKm = 0;
  coords.forEach((point, i) => {
    const prev = coords[i - 1];
    runningKm += prev ? haversineKm(prev, point) : 0;
    cumulativeKm.push(runningKm);
  });
  return { coords, cumulativeKm, totalKm: runningKm };
}

/** Index of the last vertex whose cumulative distance is <= `targetKm` (binary search). */
function findSegmentStart(cumulativeKm: readonly number[], targetKm: number): number {
  let lo = 0;
  let hi = cumulativeKm.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((cumulativeKm[mid] ?? Number.POSITIVE_INFINITY) <= targetKm) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

/**
 * Point located `fraction` (0..1, clamped) of the way along the polyline, interpolated on the
 * enclosing edge so the marker always sits on the drawn highway. Returns null for empty input.
 */
export function pointAlongPolyline(measure: PolylineMeasure, fraction: number): LonLat | null {
  const first = measure.coords[0];
  if (!first) {
    return null;
  }
  const clamped = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
  const targetKm = clamped * measure.totalKm;
  const startIdx = findSegmentStart(measure.cumulativeKm, targetKm);
  const start = measure.coords[startIdx] ?? first;
  const end = measure.coords[startIdx + 1];
  if (!end) {
    return start;
  }
  const startKm = measure.cumulativeKm[startIdx] ?? 0;
  const edgeKm = (measure.cumulativeKm[startIdx + 1] ?? startKm) - startKm;
  const t = edgeKm > 0 ? (targetKm - startKm) / edgeKm : 0;
  return [start[0] + t * (end[0] - start[0]), start[1] + t * (end[1] - start[1])];
}

/** Initial great-circle bearing from `a` to `b`, in degrees clockwise from north (0..360). */
export function bearingDeg(a: LonLat, b: LonLat): number {
  const lat1 = toRadians(a[1]);
  const lat2 = toRadians(b[1]);
  const dLon = toRadians(b[0] - a[0]);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** MapLibre (512px tiles) Mercator ground resolution at zoom 0 on the equator, meters/pixel. */
export const METERS_PER_PIXEL_Z0 = 78_271.517;

/** Shortest heading window, used at street zoom so the truck still follows each curve. */
export const MIN_HEADING_WINDOW_KM = 1.5;
/** Screen distance looked behind and ahead of the truck when it is zoomed out. */
const HEADING_WINDOW_PX = 25;

/**
 * How far behind and ahead of the truck to measure its heading at this zoom: about 25 screen
 * pixels of ground, never under 1.5 km. Zoomed out, bends too small to see on the drawn line
 * no longer turn the truck; zoomed in, it follows the road closely.
 */
export function headingWindowKm(zoom: number, latDeg: number): number {
  const cosLat = Math.max(0.01, Math.cos(toRadians(latDeg)));
  const metersPerPixel = (METERS_PER_PIXEL_Z0 * cosLat) / 2 ** zoom;
  const windowKm = (HEADING_WINDOW_PX * metersPerPixel) / 1000;
  return Number.isFinite(windowKm)
    ? Math.max(MIN_HEADING_WINDOW_KM, windowKm)
    : MIN_HEADING_WINDOW_KM;
}

/**
 * Compass heading of the road around the point `fraction` of the way along the polyline,
 * measured from `windowKm` behind it to `windowKm` ahead, so the truck faces down the road
 * and small zigzags in the line don't spin it. At either end the window is cut short.
 */
export function headingAlongPolyline(
  measure: PolylineMeasure,
  fraction: number,
  windowKm: number = MIN_HEADING_WINDOW_KM,
): number | null {
  if (measure.coords.length < 2 || measure.totalKm <= 0) {
    return null;
  }
  const clamped = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
  const windowFraction = Math.max(MIN_HEADING_WINDOW_KM, windowKm) / measure.totalKm;
  const behind = pointAlongPolyline(measure, clamped - windowFraction);
  const ahead = pointAlongPolyline(measure, clamped + windowFraction);
  if (!behind || !ahead || (behind[0] === ahead[0] && behind[1] === ahead[1])) {
    return null;
  }
  return bearingDeg(behind, ahead);
}

/** Signed turn from `fromDeg` to `toDeg` the short way round, in -180..180 degrees. */
export function shortestTurnDeg(fromDeg: number, toDeg: number): number {
  const turn = ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
  return turn === -180 ? 180 : turn;
}

/**
 * Move a heading toward its target by an exponential ease over `elapsedMs`, turning the short
 * way round. `timeConstantMs` is how long it takes to close about 63% of the gap.
 */
export function easeHeadingDeg(
  currentDeg: number,
  targetDeg: number,
  elapsedMs: number,
  timeConstantMs: number,
): number {
  const progress = timeConstantMs > 0 ? 1 - Math.exp(-Math.max(0, elapsedMs) / timeConstantMs) : 1;
  const next = currentDeg + shortestTurnDeg(currentDeg, targetDeg) * progress;
  return ((next % 360) + 360) % 360;
}
