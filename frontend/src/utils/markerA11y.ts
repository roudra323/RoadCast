import type { Marker } from "maplibre-gl";

/**
 * MapLibre gives every marker wrapper a "Map marker" label and a tab stop. Remove both:
 * decorative markers leave the tab order and the accessibility tree; interactive ones keep
 * only their inner button as the single focus target.
 */
export function quietMarkerWrapper(marker: Marker | null, options: { decorative: boolean }) {
  const element = marker?.getElement();
  if (!element) return;
  element.removeAttribute("tabindex");
  element.removeAttribute("aria-label");
  element.removeAttribute("role");
  if (options.decorative) {
    element.setAttribute("aria-hidden", "true");
  }
}
