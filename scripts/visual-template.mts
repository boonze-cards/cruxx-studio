/**
 * Visual template preview: compiles a template against a sample star, writes
 * the SVG, then rasterizes it with rsvg-convert for visual inspection.
 *
 * Usage:
 *   npx tsx scripts/visual-template.mts [template_id] [image.jpg] [portrait.jpg]
 * Default: frame_showcase_v1 with /tmp/opencode/gal_body.jpg + /tmp/opencode/gal_face.jpg
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { SvgFactory, mergeVariableValues, type CharacterRecord } from "../src/lib/svgFactory";
import { SHOWCASE_SVG, SHOWCASE_VARIABLES } from "../src/lib/showcaseSvg";

const [, , tplArg, bodyArg, faceArg] = process.argv;
const templateId = tplArg ?? "frame_showcase_v1";
const bodyPath = bodyArg ?? "/tmp/opencode/gal_body.jpg";
const facePath = faceArg ?? "/tmp/opencode/gal_face.jpg";

// The two sample photos used while designing frames_KEEP_FOR_TEMPLATE_PREVIEW
const character: CharacterRecord = {
  character_id: "char_preview",
  name: "Gal Gadot",
  category: "Actor & Producer",
  tags: '["preview"]',
  attack: 88,
  defense: 84,
  health: 90,
  image_url: `file://${bodyPath}`,
  fg_image: null,
  bg_image: null,
  frame_variant: templateId,
  wishlist_count: 100,
  variants: [],
};

const schemas: Record<string, { variables: Parameters<typeof mergeVariableValues>[0] }> = {
  frame_showcase_v1: { variables: SHOWCASE_VARIABLES },
};

const fallbackSvg: Record<string, string> = {
  frame_showcase_v1: SHOWCASE_SVG,
};

const schema = schemas[templateId];
const svgSource = fallbackSvg[templateId];
if (!schema || !svgSource) {
  console.error(`no wired schema for ${templateId}; loaders fetch from db in the app`);
  process.exit(1);
}

const custom = mergeVariableValues(schema.variables, {
  PORTRAIT_URL: `file://${facePath}`,
});

const compiled = SvgFactory.compile(svgSource, character, null, "MYTHIC", custom);
const leftovers = compiled.match(/\[\[\$[A-Z0-9_]+\]\]/g) ?? [];
const xml = SvgFactory.validateXml(compiled);

const outSvg = "/tmp/opencode/showcase_compiled.svg";
const outPng = "/tmp/opencode/showcase_preview.png";
writeFileSync(outSvg, compiled);

execFileSync("rsvg-convert", ["-w", "750", "-h", "1050", "-o", outPng, outSvg]);
console.log(
  `compiled: leftovers=${leftovers.length} xml=${xml.ok ? "OK" : "FAIL: " + xml.error}` +
    `\nsvg: ${outSvg}\npng: ${outPng}`
);
if (leftovers.length) console.log("leftover tokens:", leftovers.join(", "));
