import { CARD_HEIGHT, CARD_WIDTH, barOverlaySvg, BAR_SPEC_VERSION } from "@/lib/cardSvg";

/**
 * Client-side bake — the designer's browser is the render farm.
 *
 * The published contract: the studio's live canvas and the baked artifact
 * are produced by the same drawImage pipeline, so "what the designer sees
 * is what the bot mints" holds literally. The rendering environment
 * (browser/engine) and the full edit state become part of the revision
 * fingerprint.
 */

export interface EditionSpec {
  label: string;
  accent: string;
}

export interface BakeBar {
  area: string;
  variant: string;
}

/** Studio photo-editor state — every field is part of the rev fingerprint. */
export interface EditState {
  zoom: number; // 1 = cover fit, up to 3×
  panX: number; // -1..1 of the horizontal overflow
  panY: number; // -1..1 of the vertical overflow
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  brightness: number; // 0.4..1.8 (1 = neutral)
  contrast: number; // 0.4..1.8
  saturation: number; // 0..2
  hue: number; // degrees, -180..180
  blur: number; // px 0..14
  grayscale: number; // 0..1
  sepia: number; // 0..1
  vignette: number; // 0..1
}

export const DEFAULT_EDIT: EditState = {
  zoom: 1,
  panX: 0,
  panY: 0,
  rotate: 0,
  flipH: false,
  flipV: false,
  brightness: 1,
  contrast: 1,
  saturation: 1,
  hue: 0,
  blur: 0,
  grayscale: 0,
  sepia: 0,
  vignette: 0,
};

export type EditPatch = Partial<EditState>;

/** One-click looks — partial edit states layered over the current one. */
export const PRESETS: Array<{ id: string; label: string; edits: EditPatch }> = [
  { id: "original", label: "Original", edits: {} },
  { id: "noir", label: "Noir", edits: { grayscale: 1, contrast: 1.25, brightness: 0.95, vignette: 0.35 } },
  { id: "vintage", label: "Vintage", edits: { sepia: 0.45, contrast: 0.9, brightness: 1.05, saturation: 0.8 } },
  { id: "neon", label: "Neon", edits: { saturation: 1.55, hue: -12, contrast: 1.1 } },
  { id: "sunlit", label: "Sunlit", edits: { brightness: 1.15, saturation: 1.2, sepia: 0.15 } },
  { id: "ice", label: "Ice", edits: { saturation: 0.8, hue: 18, brightness: 1.05 } },
  { id: "dusk", label: "Dusk", edits: { brightness: 0.85, saturation: 1.3, hue: -8, contrast: 1.15, vignette: 0.25 } },
  { id: "faded", label: "Faded", edits: { saturation: 0.55, contrast: 0.85, brightness: 1.1 } },
];

export function editIsNeutral(edit: EditState): boolean {
  for (const [key, value] of Object.entries(DEFAULT_EDIT)) {
    const current = (edit as unknown as Record<string, unknown>)[key];
    if (typeof value === "boolean" && typeof current === "boolean") {
      if (value !== current) return false;
    } else if (Math.abs((current as number) - value) > 1e-3) {
      return false;
    }
  }
  return true;
}

export function filterString(edit: EditState): string {
  return [
    `brightness(${edit.brightness})`,
    `contrast(${edit.contrast})`,
    `saturate(${edit.saturation})`,
    `hue-rotate(${edit.hue}deg)`,
    `grayscale(${edit.grayscale})`,
    `sepia(${edit.sepia})`,
    `blur(${edit.blur}px)`,
  ].join(" ");
}

export function normalizeEdit(raw: unknown): EditState {
  const base = { ...DEFAULT_EDIT } as Record<string, unknown>;
  if (raw && typeof raw === "object") {
    for (const key of Object.keys(base)) {
      const incoming = (raw as Record<string, unknown>)[key];
      const def = DEFAULT_EDIT[key as keyof EditState];
      if (typeof incoming === typeof def) {
        base[key] = incoming;
      }
    }
  }
  const edit = base as unknown as EditState;
  edit.zoom = clamp2(edit.zoom, 1, 3);
  edit.panX = clamp2(edit.panX, -1, 1);
  edit.panY = clamp2(edit.panY, -1, 1);
  edit.rotate = ([0, 90, 180, 270] as const).includes(edit.rotate as 0 | 90 | 180 | 270)
    ? edit.rotate
    : 0;
  edit.brightness = clamp2(edit.brightness, 0.1, 2);
  edit.contrast = clamp2(edit.contrast, 0.1, 2);
  edit.saturation = clamp2(edit.saturation, 0, 2.5);
  edit.hue = clamp2(edit.hue, -180, 180);
  edit.blur = clamp2(edit.blur, 0, 14);
  edit.grayscale = clamp2(edit.grayscale, 0, 1);
  edit.sepia = clamp2(edit.sepia, 0, 1);
  edit.vignette = clamp2(edit.vignette, 0, 1);
  return edit;
}

function clamp2(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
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

/** Darkened edges — drawn card-space, above the art, below the bar. */
export function drawVignette(ctx: CanvasRenderingContext2D, strength: number): void {
  const r = Math.hypot(CARD_WIDTH, CARD_HEIGHT) / 2;
  const g = ctx.createRadialGradient(
    CARD_WIDTH / 2,
    CARD_HEIGHT / 2,
    r * 0.45,
    CARD_WIDTH / 2,
    CARD_HEIGHT / 2,
    r
  );
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(6,6,10,${(strength * 0.85).toFixed(3)})`);
  const prev = ctx.filter;
  ctx.filter = "none";
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.filter = prev;
}

/**
 * Draw art into ctx with cover-crop + studio edits (zoom/pan/rotate/flip/
 * filters/vignette). Shared by the live preview, the type strip and the
 * final bake — identical pixels.
 */
export function drawEditedArt(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | ImageBitmap,
  edit: EditState = DEFAULT_EDIT
): void {
  const rot = ((edit.rotate % 360) + 360) % 360;
  const rad = (rot * Math.PI) / 180;
  const swap = rot === 90 || rot === 270;
  // content space must cover these (dims swap under ±90°)
  const cw = swap ? CARD_HEIGHT : CARD_WIDTH;
  const ch = swap ? CARD_WIDTH : CARD_HEIGHT;

  const base = Math.max(cw / img.width, ch / img.height);
  const scale = base * Math.max(1, edit.zoom);
  const w = img.width * scale;
  const h = img.height * scale;
  const overX = Math.max(0, (w - cw) / 2);
  const overY = Math.max(0, (h - ch) / 2);
  const ox = clamp2(edit.panX, -1, 1) * overX;
  const oy = clamp2(edit.panY, -1, 1) * overY;

  ctx.save();
  ctx.translate(CARD_WIDTH / 2, CARD_HEIGHT / 2);
  ctx.rotate(rad);
  if (edit.flipH) ctx.scale(-1, 1);
  if (edit.flipV) ctx.scale(1, -1);
  ctx.filter = filterString(edit);
  ctx.drawImage(img, ox - w / 2, oy - h / 2, w, h);
  ctx.restore();

  if (edit.vignette > 0) {
    drawVignette(ctx, edit.vignette);
  }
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

export { CARD_WIDTH, CARD_HEIGHT, barOverlaySvg, BAR_SPEC_VERSION };
