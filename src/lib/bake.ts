import {
  CARD_HEIGHT,
  CARD_WIDTH,
  barOverlaySvg,
  BAR_SPEC_VERSION,
} from "@/lib/cardSvg";

/**
 * Client-side bake — the designer's browser is the render farm.
 *
 * The photo editing itself is owned by the embedded Filerobot editor
 * (battle-tested, MIT) — the Studio saves its output as the card's edited
 * working image. This module's only job: cover-crop the working image into
 * the 750×1050 card frame and stamp the imposed AREA · VARIANT · EDITION
 * bar — same pixels in the Studio preview and the baked artifact.
 */

export interface EditionSpec {
  label: string;
  accent: string;
}

export interface BakeBar {
  area: string;
  variant: string;
}

export { CARD_WIDTH, CARD_HEIGHT, barOverlaySvg, BAR_SPEC_VERSION };

/** sha256 hex of raw bytes (crypto.subtle — same in Node and browser). */
export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image load failed"));
    img.src = url;
  });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("canvas encode failed"));
    }, "image/png");
  });
}

/**
 * Bake ONE edition tier: working image (edited or raw) cover-cropped into
 * the card frame + imposed bar → PNG blob.
 */
export async function bakeEdition(
  artSrc: string,
  bar: BakeBar,
  edition: EditionSpec
): Promise<Blob> {
  const artImg = await loadImageFromUrl(artSrc);

  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d unavailable");

  // cover-crop: the working image fills the frame, edges cropped
  const base = Math.max(CARD_WIDTH / artImg.width, CARD_HEIGHT / artImg.height);
  const w = artImg.width * base;
  const h = artImg.height * base;
  ctx.drawImage(artImg, (CARD_WIDTH - w) / 2, (CARD_HEIGHT - h) / 2, w, h);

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
