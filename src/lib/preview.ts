/**
 * Wrap a compiled SVG in a minimal HTML document for preview iframes:
 * zero body margin and overflow hidden so the canvas never shows
 * scrollbars, and clamp the SVG to the iframe box.
 */
export function previewDocument(svg: string): string {
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8">` +
    `<style>` +
    `html,body{margin:0;padding:0;overflow:hidden;height:100%}` +
    `svg{display:block;max-width:100%;max-height:100%}` +
    `</style></head><body>${svg}</body></html>`
  );
}

/** Extract the card height (viewBox or height attr) from an SVG string. */
export function readSvgHeight(svg: string): number {
  const viewBox = svg.match(/viewBox\s*=\s*"([^"]+)"/)?.[1];
  if (viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && Number.isFinite(parts[3])) return parts[3];
  }
  return Number(svg.match(/\sheight="(\d+(?:\.\d+)?)"/)?.[1]) || 1050;
}
