import { CARD_HEIGHT, CARD_WIDTH, barOverlaySvg, BAR_SPEC_VERSION } from "@/lib/cardSvg";

/**
 * Client-side bake — the designer's browser is the render farm.
 *
 * The published contract: the portal's live preview canvas and the baked
 * artifact are produced by the same drawImage pipeline, so "what the designer
 * saw is what the bot mints" holds literally. The rendering environment
 * (browser/engine) and the edit state become part of the revision fingerprint.
 */

export interface EditionSpec {
  label: string;
  accent: string;
}

export interface BakeBar {
  area: string;
  variant: string;
}

/** Live photo-editor state — every field is part of the revision fingerprint. */
export interface EditState {
  zoom: number; // 1 = cover fit, >1 zoomed in
  panX: number; // normalized offsets (-0.5..0.5 of overflow), relative to overflow
  panY: number;
  brightness: number; // 0.5..1.5 (1 = neutral)
  contrast: number; // 0.5..1.5
  saturation: number; // 0..2
}

export const DEFAULT_EDIT: EditState = {
  zoom: 1,
  panX: 0,
  panY: 0,
  brightness: 1,
  contrast: 1,
  saturation: 1,
};

export function editIsNeutral(edit: EditState): boolean {
  return (
    Math.abs(edit.zoom - 1) < 1e-3 &&
    Math.abs(edit.panX) < 1e-3 &&
    Math.abs(edit.panY) < 1e-3 &&
    Math.abs(edit.brightness - 1) < 1e-3 &&
    Math.abs(edit.contrast - 1) < 1e-3 &&
    Math.abs(edit.saturation - 1) < 1e-3
  );
}

export function filterString(edit: EditState): string {
  return [
    `brightness(${edit.brightness})`,
    `contrast(${edit.contrast})`,
    `saturate(${edit.saturation})`,
  ].join(" ");
}

async function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("image decode failed"));
    });
  }
  return img;
}

/**
 * Draw art into ctx with cover-crop + live edits (zoom/pan/filters).
 * Shared by the interactive preview and the final bake — identical pixels.
 */
export function drawEditedArt(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | ImageBitmap,
  edit: EditState = DEFAULT_EDIT
): void {
  const base = Math.max(CARD_WIDTH / img.width, CARD_HEIGHT / img.height);
  const scale = base * Math.max(1, edit.zoom);
  const w = img.width * scale;
  const h = img.height * scale;
  // pan travels only within the overflow, so the card never shows gutters
  const maxX = Math.max(0, (w - CARD_WIDTH) / 2) * 2;
  const maxY = Math.max(0, (h - CARD_HEIGHT) / 2) * 2;
  const x = (CARD_WIDTH - w) / 2 + edit.panX * maxX * (w > CARD_WIDTH ? 0.5 : 0);
  const y = (CARD_HEIGHT - h) / 2 - edit.panY * maxY * (h > CARD_HEIGHT ? 0.5 : 0);
  ctx.save();
  ctx.filter = filterString(edit);
  ctx.drawImage(img, x, y, w, h);
  ctx.restore();
}

/** sha256 hex of raw bytes (crypto.subtle — same in Node and browser). */
export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("canvas encode failed"));
    }, "image/png");
  });
}

/** Bake ONE edition tier: edited art + imposed bar → PNG blob. */
export async function bakeEdition(
  artUrl: string,
  bar: BakeBar,
  edition: EditionSpec,
  edit: EditState = DEFAULT_EDIT
): Promise<Blob> {
  const artImg = await loadImageFromUrl(artUrl);

  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d unavailable");

  drawEditedArt(ctx, artImg, edit);

  const overlay = await loadImageFromUrl(
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      barOverlaySvg({
        area: bar.area,
        variant: bar.variant,
        edition: edition.label,
        accent: edition.accent,
      })
    )}`
  );
  ctx.drawImage(overlay, 0, 0);

  return canvasToPngBlob(canvas);
}

export { BAR_SPEC_VERSION };
