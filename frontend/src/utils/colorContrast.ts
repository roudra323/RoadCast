const DARK_TEXT = "#0f172a";
const LIGHT_TEXT = "#ffffff";

/** Convert one 0–255 sRGB channel to linear light, per WCAG. */
function channelToLinear(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.039_28 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a `#rrggbb` colour; null for anything else. */
export function relativeLuminance(hex: string): number | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return null;
  const [r, g, b] = [match[1], match[2], match[3]].map((part) =>
    channelToLinear(Number.parseInt(part ?? "0", 16)),
  );
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** WCAG contrast ratio (1–21) between two `#rrggbb` colours; null if either is not hex. */
export function contrastRatio(a: string, b: string): number | null {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (la === null || lb === null) return null;
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** White or dark slate, whichever reads better on a solid fill such as a risk-tier chip. */
export function readableTextOn(fillHex: string): string {
  const onDark = contrastRatio(fillHex, LIGHT_TEXT) ?? 0;
  const onLight = contrastRatio(fillHex, DARK_TEXT) ?? 0;
  return onDark >= onLight ? LIGHT_TEXT : DARK_TEXT;
}
