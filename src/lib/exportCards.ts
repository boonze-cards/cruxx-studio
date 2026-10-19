import JSZip from "jszip";
import {
  DEFAULT_PRINT_RARITY,
  SvgFactory,
  mergeVariableValues,
  pickTemplateFor,
  resolveCard,
  type CardTarget,
  type Rarity,
  type TemplateRecord,
} from "@/lib/svgFactory";

/**
 * Client-side high-resolution batch export.
 * Compiles each (character × variant) target, optionally inlines remote
 * artwork, rasterizes PNGs via canvas, and streams into a JSZip download.
 */

export interface ExportOptions {
  format: "svg" | "png";
  scale: 1 | 2 | 3 | 4;
  inlineImages?: boolean;
  /** Force one template for the whole batch (overrides each target's frame). */
  templateOverride?: string;
  /** Print tier burned into every card of the batch (default: MYTHIC). */
  printRarity?: Rarity;
  onProgress?: (current: number, total: number, label: string) => void;
}

/**
 * Best-effort inlining of remote <image> references into data URIs so the
 * canvas rasterizer can paint external artwork (SVG loaded into an Image
 * element runs in "secure static mode" and blocks network fetches).
 * Images that fail CORS are left as-is.
 */
async function inlineRemoteImages(svg: string): Promise<string> {
  const urls = new Set<string>();
  for (const match of svg.matchAll(/<image[^>]*?href="(https?:\/\/[^"]+)"/g)) {
    urls.add(match[1]);
  }
  if (urls.size === 0) return svg;

  const replacements = new Map<string, string>();
  await Promise.all(
    [...urls].map(async (url) => {
      try {
        const response = await fetch(url, { mode: "cors" });
        if (!response.ok) return;
        const blob = await response.blob();
        const dataUrl = await new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        });
        if (dataUrl) replacements.set(url, dataUrl);
      } catch {
        /* CORS or network failure — keep original URL */
      }
    })
  );

  let output = svg;
  for (const [url, dataUrl] of replacements) {
    output = output.replaceAll(url, dataUrl);
  }
  return output;
}

function readSvgSize(svg: string): { width: number; height: number } {
  const viewBox = svg.match(/viewBox\s*=\s*"([^"]+)"/)?.[1];
  if (viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
      return { width: parts[2], height: parts[3] };
    }
  }
  const width = Number(svg.match(/\swidth="(\d+(?:\.\d+)?)"/)?.[1]) || 750;
  const height = Number(svg.match(/\sheight="(\d+(?:\.\d+)?)"/)?.[1]) || 1050;
  return { width, height };
}

function rasterizeSvgToBlob(svgString: string, scale = 2): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);

    img.onload = () => {
      const { width, height } = readSvgSize(svgString);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("Canvas 2D context unavailable"));
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob((blob) => {
        URL.revokeObjectURL(url);
        if (blob) resolve(blob);
        else reject(new Error("Canvas rasterization failed"));
      }, "image/png");
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to rasterize SVG (check artwork URLs / CORS)"));
    };

    img.src = url;
  });
}

function targetFilename(
  target: CardTarget,
  printRarity: Rarity
): string {
  const { character, variant } = target;
  const suffix =
    variant.variant_key === "base" ? "" : `_${variant.variant_key}`;
  return `${character.character_id}${suffix}_${printRarity.toLowerCase()}`;
}

export async function exportBatchCards(
  targets: CardTarget[],
  templatesMap: Map<string, TemplateRecord>,
  options: ExportOptions
): Promise<Blob | null> {
  const templates = [...templatesMap.values()];
  const { format, scale, inlineImages, onProgress } = options;
  const printRarity = options.printRarity ?? DEFAULT_PRINT_RARITY;
  /** Resolves the print tier's frame record (explicit override → rarity-aware pick) */
  function pickFrame(resolved: { frame_target: string }): TemplateRecord | null {
    const overrideId = options.templateOverride;
    if (overrideId && templatesMap.get(overrideId)) return templatesMap.get(overrideId)!;
    return pickTemplateFor(templates, resolved.frame_target, printRarity) ?? null;
  }

  if (targets.length === 0) return null;

  const zip = new JSZip();
  const total = targets.length;
  const fallbackTemplate = templates[0]?.svg_content;

  for (let i = 0; i < total; i++) {
    const target = targets[i];
    const resolved = resolveCard(target.character, target.variant, printRarity);
    const frame = pickFrame(resolved);
    const templateSvg = frame?.svg_content ?? fallbackTemplate;

    if (!templateSvg) continue;

    let compiledSvg = SvgFactory.compile(
      templateSvg,
      target.character,
      target.variant,
      printRarity,
      mergeVariableValues(frame?.variables)
    );
    if (inlineImages) {
      compiledSvg = await inlineRemoteImages(compiledSvg);
    }

    const baseFilename = targetFilename(target, printRarity);

    if (format === "png") {
      try {
        const pngBlob = await rasterizeSvgToBlob(compiledSvg, scale);
        zip.file(`${baseFilename}.png`, pngBlob);
      } catch (e) {
        zip.file(`${baseFilename}_ERROR.txt`, String(e));
      }
    } else {
      zip.file(`${baseFilename}.svg`, compiledSvg);
    }

    onProgress?.(i + 1, total, `${target.character.name} · ${resolved.variant_name}`);
  }

  zip.file(
    "manifest.json",
    JSON.stringify(
      {
        exported_at: new Date().toISOString(),
        format,
        scale,
        count: targets.length,
        cards: targets.map((t) => {
          const resolved = resolveCard(t.character, t.variant, printRarity);
          return {
            character_id: t.character.character_id,
            variant_key: t.variant.variant_key,
            card_code: resolved.card_code,
            edition: resolved.edition,
            rarity: resolved.rarity,
            frame: resolved.frame_target,
          };
        }),
      },
      null,
      2
    )
  );

  return zip.generateAsync({ type: "blob" });
}

/** Triggers a browser download for an arbitrary blob. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** Single-file convenience download for the preview panel. */
export async function downloadCompiledCard(
  compiledSvg: string,
  filenameBase: string,
  format: "svg" | "png",
  scale: number
): Promise<void> {
  if (format === "svg") {
    downloadBlob(
      new Blob([compiledSvg], { type: "image/svg+xml;charset=utf-8" }),
      `${filenameBase}.svg`
    );
    return;
  }
  const blob = await rasterizeSvgToBlob(
    await inlineRemoteImages(compiledSvg),
    scale
  );
  downloadBlob(blob, `${filenameBase}@${scale}x.png`);
}
