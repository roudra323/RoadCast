import type { Map as MaplibreMap } from "maplibre-gl";
import { MAP_UI_COLORS } from "@/theme/theme";

export const TRUCK_ICON_ID = "roadcast-truck-glyph";

/** Material "LocalShipping" glyph path on a 24x24 viewBox. */
const TRUCK_GLYPH_PATH =
  "M20 8h-3V4H3c-1.1 0-2 .9-2 2v11h2c0 1.66 1.34 3 3 3s3-1.34 3-3h6c0 1.66 1.34 3 3 3s3-1.34 " +
  "3-3h2v-5zM6 18.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5m13.5-9 " +
  "1.5 2H17V9.5zM18 18.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5";
const GLYPH_VIEWBOX_PX = 24;
const GLYPH_CSS_PX = 18;
const ICON_PIXEL_RATIO = 2;

/** Rasterize the white truck glyph once; returns null where no 2D canvas is available. */
function rasterizeTruckGlyph(): ImageData | null {
  const sizePx = GLYPH_CSS_PX * ICON_PIXEL_RATIO;
  const canvas = document.createElement("canvas");
  canvas.width = sizePx;
  canvas.height = sizePx;
  const context = canvas.getContext("2d");
  if (!context) {
    return null;
  }
  const scale = sizePx / GLYPH_VIEWBOX_PX;
  context.scale(scale, scale);
  context.fillStyle = MAP_UI_COLORS.markerStroke;
  context.fill(new Path2D(TRUCK_GLYPH_PATH));
  return context.getImageData(0, 0, sizePx, sizePx);
}

/** Register the truck glyph on the current style if it is missing. */
function ensureTruckIcon(map: MaplibreMap): void {
  if (map.hasImage(TRUCK_ICON_ID)) {
    return;
  }
  const image = rasterizeTruckGlyph();
  if (image) {
    map.addImage(TRUCK_ICON_ID, image, { pixelRatio: ICON_PIXEL_RATIO });
  }
}

/**
 * Install the truck glyph once per map. Basemap style swaps drop custom images, so the glyph
 * is re-added from `styleimagemissing` whenever the new style asks for it.
 */
export function installTruckIcon(map: MaplibreMap): void {
  ensureTruckIcon(map);
  map.on("styleimagemissing", (event: { readonly id: string }) => {
    if (event.id === TRUCK_ICON_ID) {
      ensureTruckIcon(map);
    }
  });
}
