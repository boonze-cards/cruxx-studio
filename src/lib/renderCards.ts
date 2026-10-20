import type { CharacterRecord, Rarity, VariantRecord } from "@/lib/svgFactory";
import { DEFAULT_PRINT_RARITY, SvgFactory, mergeVariableValues, pickTemplateFor, resolveCard } from "@/lib/svgFactory";
import { loadTemplates } from "@/lib/queries";
import { db } from "@/lib/db";

/**
 * Server-side card rasterization (sharp → libvips → librsvg, no system deps).
 *
 * librsvg inside libvips refuses external file/http references, so every
 * artwork slot is pre-resolved into an inline data: URI before compiling:
 *   • /api/media/<id>  → bytes straight out of the db
 *   • data:…           → passed through
 *   • http(s)://…      → fetched once and memoized (LRU-capped for the 1GB box)
 * Render runs strictly sequentially — parallel sharp jobs would spike RSS.
 */

const URL_CACHE_MAX = 24;
const dataUriCache = new Map<string, string>();

function cachePut(key: string, value: string): string {
  if (dataUriCache.size >= URL_CACHE_MAX) {
    // Nuke-and-rebuild is cheap and keeps the cache tiny on low-RAM hosts.
    const firstKey = dataUriCache.keys().next().value;
    if (firstKey !== undefined) dataUriCache.delete(firstKey);
  }
  dataUriCache.set(key, value);
  return value;
}

async function fetchRemoteAsDataUri(url: string): Promise<string | null> {
  if (!/^https?:\/\//.test(url)) return null;
  const cached = dataUriCache.get(url);
  if (cached) return cached;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const mime = res.headers.get("content-type") ?? "image/jpeg";
    if (!mime.startsWith("image/")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > 12_000_000) return null;
    return cachePut(url, `data:${mime};base64,${buf.toString("base64")}`);
  } catch {
    return null;
  }
}

/** Any artwork reference → inline data URI (db / remote / already-inline). */
async function toInlineDataUri(ref: string | null | undefined): Promise<string | null> {
  const url = (ref ?? "").trim();
  if (!url) return null;
  if (url.startsWith("data:")) return url;

  const mediaMatch = /^\/api\/media\/([A-Za-z0-9_-]+)$/.exec(url);
  if (mediaMatch) {
    const key = `media:${mediaMatch[1]}`;
    const cached = dataUriCache.get(key);
    if (cached) return cached;
    const { rows } = await db.execute({
      sql: "SELECT mime, bytes FROM media WHERE media_id = ?",
      args: [mediaMatch[1]],
    });
    if (rows.length === 0) return null;
    const mime = String(rows[0].mime ?? "image/png");
    const raw = rows[0].bytes as unknown;
    const buf =
      raw instanceof ArrayBuffer
        ? Buffer.from(new Uint8Array(raw))
        : raw instanceof Uint8Array
          ? Buffer.from(raw)
          : Buffer.from(String(raw) ?? "", "binary");
    if (!buf || buf.length === 0) return null;
    return cachePut(key, `data:${mime};base64,${buf.toString("base64")}`);
  }

  return fetchRemoteAsDataUri(url);
}

/**
 * http(s) templateUrlTo resolve a fade href="X" attribute into a data: URI — inlines the
 * given SVG's three artwork slots (image/fg/bg tokens all flow through these
 * XML attributes after compile).
 */
async function inlineSvgArtwork(svg: string): Promise<string> {
  const hrefs = [...svg.matchAll(/href="(data:[^"]*|\/api\/media\/[^"]*|https?:\/\/[^"]*)"/g)].map(
    (m) => m[1]
  );
  let out = svg;
  for (const href of hrefs) {
    const dataUri = await toInlineDataUri(href);
    if (!dataUri) continue;
    // Replacement string — "$" sequences must not be interpreted.
    out = out.split(href).join(dataUri);
  }
  return out;
}

/** Card target clone whose artwork slots point at inline data URIs. */
async function inlineTargetArtwork(c: CharacterRecord, v: VariantRecord) {
  const [fg, bg, img, variantImg] = await Promise.all([
    toInlineDataUri(c.fg_image),
    toInlineDataUri(c.bg_image),
    toInlineDataUri(c.image_url),
    toInlineDataUri(v.image_url),
  ]);
  const character: CharacterRecord = {
    ...c,
    fg_image: fg ?? c.fg_image,
    bg_image: bg ?? c.bg_image,
    image_url: img ?? c.image_url,
  };
  const variant: VariantRecord = { ...v, image_url: variantImg ?? v.image_url };
  return { character, variant };
}

export interface RenderResult {
  png: Buffer;
  width: number;
  height: number;
}

/** Elements carrying data-fit="W" (giant name lines) — librsvg ignores
 *  textLength, so we measure ink width on a probe render and shrink the
 *  font-size until the line fits its box. */
const FIT_RE = /<text([^>]*?)data-fit="(\d+)"([^>]*)>([^<]*)<\/text>/g;

async function fitNameLines(svg: string): Promise<string> {
  // Collect first, rewrite from the end backwards — earlier splices never
  // invalidate the offsets of later matches.
  const matches = [...svg.matchAll(FIT_RE)].sort(
    (a, b) => (b.index ?? 0) - (a.index ?? 0)
  );
  if (matches.length === 0) return svg;

  const sharpMod = await import("sharp");
  let out = svg;

  for (const match of matches) {
    const offset = match.index ?? 0;
    // All attributes of this <text> may live on either side of data-fit
    // All attributes of this <text> may live on either side of data-fit
    const attrs = match[1] + match[3];
    const fitWidth = Number(match[2]);
    const content = match[4];
    const fontSize = Number(/font-size="([\d.]+)"/.exec(attrs)?.[1] ?? 0);
    if (!fontSize || fitWidth <= 0) continue;
    const letterSpacing = Number(/letter-spacing="(-?[\d.]+)"/.exec(attrs)?.[1] ?? 0);
    // font-family/weight may sit on an ancestor <g> — check the nearby context
    const context = svg.slice(Math.max(0, offset - 700), offset + match[0].length);
    const family =
      /font-family="([^"]+)"/.exec(context)?.[1] ?? "sans-serif";
    const weight = /font-weight="(\d+)"/.exec(context)?.[1] ?? "normal";

    // Probe: same text at the same size on a wide transparent canvas.
    const probeH = Math.ceil(fontSize * 1.9);
    const probeW = Math.ceil(fitWidth * 4 + 200);
    const probe =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${probeW}" height="${probeH}" viewBox="0 0 ${probeW} ${probeH}">` +
      `<text x="30" y="${Math.ceil(fontSize * 1.35)}" font-size="${fontSize}" ` +
      `font-weight="${weight}" font-family="${family}" letter-spacing="${letterSpacing}" ` +
      `fill="white">${content}</text></svg>`;

    try {
      const probeBuf = await sharpMod
        .default(Buffer.from(probe), { density: 96 })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const { data, info } = probeBuf;
      let left = -1;
      let right = -1;
      for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
          if (data[(y * info.width + x) * 4 + 3] > 0) {
            if (left < 0 || x < left) left = x;
            if (x > right) right = x;
          }
        }
      }
      if (left < 0 || right <= left) continue; // no ink (empty token) — leave as is
      const ink = right - left + 1;
      if (ink <= fitWidth) continue; // fits at natural size
      const scale = fitWidth / ink;
      const newFs = Math.max(24, Math.floor(fontSize * scale * 10) / 10);
      const newLs = Math.floor(letterSpacing * scale * 10) / 10;
      // Rewrite this exact element occurrence
      const whole = match[0];
      let updated = whole.replace(/font-size="[\d.]+"/, `font-size="${newFs}"`);
      if (newLs !== letterSpacing) {
        updated = updated.replace(/letter-spacing="(-?[\d.]+)"/, `letter-spacing="${newLs}"`);
      }
      out = out.slice(0, offset) + updated + out.slice(offset + whole.length);
    } catch {
      // Probe failure → leave natural; better slightly clipped than broken.
    }
  }
  return out;
}


/** Compile (character × variant × print tier) → single-card PNG buffer. */
export async function renderCardPng(
  character: CharacterRecord,
  variant: VariantRecord,
  rarity: Rarity,
  themeOverrides: Record<string, string> = {}
): Promise<RenderResult> {
  const { character: c, variant: v } = await inlineTargetArtwork(character, variant);
  const templates = await loadTemplates();
  const template =
    pickTemplateFor(templates, v.frame_variant?.trim() || c.frame_variant?.trim() || "", rarity) ??
    templates[0];
  if (!template) throw new Error("No template available");
  const card = resolveCard(c, v, rarity);
  const custom = {
    ...mergeVariableValues(template.variables, themeOverrides),
    FG_URL: card.fg_url,
    BG_URL: card.bg_url,
    IMAGE_URL: card.image_url,
  };
  const svg = SvgFactory.compile(template.svg_content, c, v, rarity, custom);
  const svgInlined = await inlineSvgArtwork(svg);
  const svgFitted = await fitNameLines(svgInlined);
  const sharpMod = await import("sharp");
  const png = await sharpMod
    .default(Buffer.from(svgFitted), { density: 96 })
    .resize(750, 1050)
    .png()
    .toBuffer();
  return { png, width: 750, height: 1050 };
}

/** Compose up to 3 card PNGs side-by-side into one drop sheet. */
export async function composeDropSheet(cards: RenderResult[]): Promise<RenderResult> {
  if (cards.length === 0) throw new Error("Nothing to compose");
  if (cards.length === 1) return cards[0];
  const gap = 16;
  const width = cards.reduce((sum, c) => sum + c.width, 0) + gap * (cards.length - 1);
  const height = Math.max(...cards.map((c) => c.height));
  const sharpMod = await import("sharp");
  let left = 0;
  const layers = cards.map((c) => {
    const layer = { input: c.png, left, top: 0 };
    left += c.width + gap;
    return layer;
  });
  const png = await sharpMod
    .default({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(layers)
    .png()
    .toBuffer();
  return { png, width, height };
}

export { DEFAULT_PRINT_RARITY };
