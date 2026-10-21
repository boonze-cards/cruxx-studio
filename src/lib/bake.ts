import { CARD_HEIGHT, CARD_WIDTH, barOverlaySvg, BAR_SPEC_VERSION } from "@/lib/cardSvg";

/**
 * Client-side bake — the designer's browser is the render farm.
 *
 * The published contract: the portal preview and the baked artifact are
 * produced by the same drawImage pipeline, so "what the designer saw is what
 * the bot mints" holds literally. The rendering environment (browser/engine)
 * is reported at publish time and becomes part of the revision fingerprint.
 */

export interface EditionSpec {
  label: string;
  accent: string;
}

export interface BakeBar {
  area: string;
  variant: string;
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

/** Center-cover: scale art so it fills 750×1050, cropping the overflow. */
function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement
): void {
  const scale = Math.max(CARD_WIDTH / img.naturalWidth, CARD_HEIGHT / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, (CARD_WIDTH - w) / 2, (CARD_HEIGHT - h) / 2, w, h);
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

/** Bake ONE edition tier: art + imposed bar → PNG blob. */
export async function bakeEdition(
  artUrl: string,
  bar: BakeBar,
  edition: EditionSpec
): Promise<Blob> {
  const artImg = await loadImageFromUrl(artUrl);

  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d unavailable");

  ctx.drawImage(artImg, 0, 0, CARD_WIDTH, CARD_HEIGHT);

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
