import type { Map as MaplibreMap } from "maplibre-gl";
import { TRUCK_SPRITE_COLORS as C } from "@/theme/theme";

export const TRUCK_ICON_ID = "roadcast-truck-topdown";

/** Sprite box in CSS px; the rig sits centred so map rotation pivots on its middle. */
const SPRITE_WIDTH_PX = 28;
const SPRITE_HEIGHT_PX = 56;
const ICON_PIXEL_RATIO = 2;

type Ctx = CanvasRenderingContext2D;

/** Left-to-right gradient so the box reads as lit from one side, like the reference rig. */
function sideLitGradient(ctx: Ctx, x0: number, x1: number, stops: readonly string[]) {
  const gradient = ctx.createLinearGradient(x0, 0, x1, 0);
  stops.forEach((color, i) => gradient.addColorStop(i / (stops.length - 1), color));
  return gradient;
}

/** Fill a rounded rectangle on the canvas. */
function fillRoundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

/** 53' trailer: white corrugated box with a soft ground shadow and rear door bar. */
function drawTrailer(ctx: Ctx) {
  ctx.save();
  ctx.shadowColor = C.shadow;
  ctx.shadowBlur = 3;
  ctx.shadowOffsetX = 1;
  ctx.shadowOffsetY = 1.5;
  ctx.fillStyle = sideLitGradient(ctx, 5, 23, [
    C.trailerSide,
    C.trailerLight,
    C.trailerMid,
    C.trailerEdge,
  ]);
  fillRoundRect(ctx, 5, 19, 18, 33, 1.2);
  ctx.restore();

  ctx.strokeStyle = C.trailerRib;
  ctx.lineWidth = 0.4;
  for (let y = 21.5; y < 51; y += 2.4) {
    ctx.beginPath();
    ctx.moveTo(5.6, y);
    ctx.lineTo(22.4, y);
    ctx.stroke();
  }
  ctx.strokeStyle = C.trailerOutline;
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.roundRect(5, 19, 18, 33, 1.2);
  ctx.stroke();
  ctx.fillStyle = C.trailerDoor;
  fillRoundRect(ctx, 5.4, 50.6, 17.2, 1.1, 0.5);
}

/** Crimson sleeper cab facing north: bumper, windshield, roof panel, mirrors and beacon. */
function drawCab(ctx: Ctx) {
  ctx.fillStyle = C.hitch;
  fillRoundRect(ctx, 11, 16.5, 6, 3, 0.6);

  ctx.save();
  ctx.shadowColor = C.shadow;
  ctx.shadowBlur = 2.5;
  ctx.shadowOffsetX = 1;
  ctx.shadowOffsetY = 1.5;
  ctx.fillStyle = sideLitGradient(ctx, 6, 22, [C.cabShade, C.cabBody, C.cabMid, C.cabEdgeDark]);
  fillRoundRect(ctx, 6, 4, 16, 13.5, 3);
  ctx.restore();

  ctx.fillStyle = C.cabRoof;
  fillRoundRect(ctx, 8, 9.5, 12, 6.5, 1.5);
  ctx.fillStyle = C.glass;
  fillRoundRect(ctx, 7.5, 5.2, 13, 3.4, 1.2);
  ctx.fillStyle = C.chrome;
  fillRoundRect(ctx, 7, 3, 14, 1.3, 0.6);
  fillRoundRect(ctx, 4.4, 7.4, 1.6, 2.2, 0.5);
  fillRoundRect(ctx, 22, 7.4, 1.6, 2.2, 0.5);
  ctx.fillStyle = C.beacon;
  ctx.beginPath();
  ctx.arc(14, 12.8, 1.2, 0, Math.PI * 2);
  ctx.fill();
}

/** Rasterize the rig once; returns null where no 2D canvas is available. */
function rasterizeTruckSprite(): ImageData | null {
  const canvas = document.createElement("canvas");
  canvas.width = SPRITE_WIDTH_PX * ICON_PIXEL_RATIO;
  canvas.height = SPRITE_HEIGHT_PX * ICON_PIXEL_RATIO;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }
  ctx.scale(ICON_PIXEL_RATIO, ICON_PIXEL_RATIO);
  drawTrailer(ctx);
  drawCab(ctx);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** Register the truck sprite on the current style if it is missing. */
function ensureTruckIcon(map: MaplibreMap): void {
  if (map.hasImage(TRUCK_ICON_ID)) {
    return;
  }
  const image = rasterizeTruckSprite();
  if (image) {
    map.addImage(TRUCK_ICON_ID, image, { pixelRatio: ICON_PIXEL_RATIO });
  }
}

/**
 * Install the truck sprite once per map. Style reloads drop custom images, so the sprite is
 * re-added from `styleimagemissing` whenever the style asks for it.
 */
export function installTruckIcon(map: MaplibreMap): void {
  ensureTruckIcon(map);
  map.on("styleimagemissing", (event: { readonly id: string }) => {
    if (event.id === TRUCK_ICON_ID) {
      ensureTruckIcon(map);
    }
  });
}
