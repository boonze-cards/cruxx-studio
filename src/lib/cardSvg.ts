import { areaIconPath, areaLabel } from "@/lib/areas";

/**
 * Bar overlay v1 — the only thing the system imposes on a card.
 * A single full-bleed PNG (name/design baked into the artwork by the
 * designer) gets this 4-cell bar: AREA · VARIANT · EDITION, each label
 * stacked over its value, with the area's domain icon on the right.
 *
 * Rendered as an SVG string; used identically by the portal's live DOM
 * preview (as a data-URI <img>) and the client-side publish bake.
 */

export const CARD_WIDTH = 750;
export const CARD_HEIGHT = 1050;
export const BAR_HEIGHT = 96;
export const BAR_SPEC_VERSION = 1;

export interface BarSpecInput {
  area: string;
  variant: string;
  edition: string; // resolved edition label
  accent: string; // edition tier color
}

const esc = (s: string): string =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const clip = (s: string, max: number): string =>
  s.length > max ? `${s.slice(0, max - 1)}…` : s;

/**
 * Full-canvas transparent overlay SVG (same 750×1050 space as the art).
 * The transparent top half lets bake compose it straight over the image.
 */
export function barOverlaySvg(spec: BarSpecInput): string {
  const { width, barHeight } = { width: CARD_WIDTH, barHeight: BAR_HEIGHT };
  const barTop = CARD_HEIGHT - barHeight;
  const font = "Archivo, Arial, Helvetica, sans-serif";
  const cell1 = 40; // AREA value x
  const cell2 = width * 0.44; // VARIANT value x
  const cell3 = width - 116; // EDITION value x (right-anchored before icon)

  const areaValue = clip(spec.area, 16);
  const variantValue = clip(spec.variant, 20);
  const editionValue = clip(spec.edition, 16);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${CARD_HEIGHT}" viewBox="0 0 ${width} ${CARD_HEIGHT}">
  <!-- transparent art zone -->
  <g clip-path="url(#bargapclip)">
    <rect x="0" y="${barTop}" width="${width}" height="${barHeight}" fill="url(#bargrad)"/>
    <rect x="0" y="${barTop}" width="${width}" height="2" fill="${spec.accent}" opacity="0.9"/>
    ${/* hairline sparkle ticks along the accent line */ ""}
    <circle cx="${width - 28}" cy="${barTop + 1}" r="3" fill="${spec.accent}"/>
    <g fill="${spec.accent}" opacity="0.55">
      <circle cx="18" cy="${barTop + 1}" r="2"/>
      <circle cx="26" cy="${barTop + 1}" r="1.4"/>
    </g>
    <g font-family="${font}">
      <text x="${cell1}" y="${barTop + 34}" font-size="15" font-weight="700"
            letter-spacing="4" fill="rgba(255,255,255,.55)">AREA</text>
      <text x="${cell1}" y="${barTop + 74}" font-size="30" font-weight="800"
            fill="${spec.accent}">${esc(areaValue)}</text>

      <text x="${cell2}" y="${barTop + 34}" font-size="15" font-weight="700"
            letter-spacing="4" fill="rgba(255,255,255,.55)">VARIANT</text>
      <text x="${cell2}" y="${barTop + 74}" font-size="30" font-weight="800"
            fill="#ffffff">${esc(variantValue)}</text>

      <text x="${cell3}" y="${barTop + 34}" font-size="15" font-weight="700"
            letter-spacing="4" fill="rgba(255,255,255,.55)">EDITION</text>
      <text x="${cell3}" y="${barTop + 74}" font-size="30" font-weight="800"
            text-anchor="start" fill="${spec.accent}">${esc(editionValue)}</text>

      ${/* domain icon at far right */ ""}
      <g transform="translate(${width - 84},${barTop + 30})" fill="none"
         stroke="rgba(255,255,255,.85)" stroke-width="2"
         stroke-linecap="round" stroke-linejoin="round">
        ${areaIconPath(spec.area)}
      </g>
    </g>
  </g>
  <defs>
    <clipPath id="bargapclip"><rect x="0" y="${barTop}" width="${width}" height="${barHeight}"/></clipPath>
    <linearGradient id="bargrad" x1="0" y1="${barTop}" x2="0" y2="${barTop + barHeight}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="rgba(10,10,14,0.55)"/>
      <stop offset="0.18" stop-color="rgba(10,10,14,0.86)"/>
      <stop offset="1" stop-color="rgba(6,6,10,0.96)"/>
    </linearGradient>
  </defs>
</svg>`;
}

/** cell3 re-anchoring helper used above; kept local for tweakability. */
export function cellXs(): { area: number; variant: number; edition: number } {
  return { area: 40, variant: CARD_WIDTH * 0.44, edition: CARD_WIDTH - 116 };
}
