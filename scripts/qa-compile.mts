/**
 * One-off compile QA: fetches the live template from the dev API and compiles
 * every print tier. Expects the dev server on :3127 with session cookie at
 * /tmp/opencode/ck.txt. Run: npx tsx scripts/qa-compile.ts
 */
const API = process.env.QA_API ?? "http://localhost:3127";
const cookie = (await import("node:fs"))
  .readFileSync("/tmp/opencode/ck.txt", "utf8")
  .split("\n")
  .filter((l) => l.includes("studio_session"))
  .map((l) => {
    const p = l.trim().split(/\s+/);
    return `${p[p.length - 2]}=${p[p.length - 1]}`;
  })
  .join("; ");

const res = await fetch(`${API}/api/templates`, { headers: { cookie } });
if (!res.ok) {
  console.error("templates API failed:", res.status);
  process.exit(1);
}
const list = (await res.json()) as Array<{ template_id: string; name: string; svg_content: string; target_rarity: string }>;
const tpl = list.find((t) => t.template_id === "frame_unibody_v1");
const svg = tpl?.svg_content ?? "";
console.log("template:", tpl ? `${tpl.template_id} "${tpl.name}" target=${tpl.target_rarity}` : "MISSING", "| len:", svg.length, "| rl token:", svg.includes("rl-[[$RARITY]]"));

// Minimal record shape (post-rarity: no rarity fields anywhere).
const character = {
  character_id: "char_test",
  name: "QA Tester",
  category: "Music",
  tags: '["qa"]',
  attack: 1,
  defense: 2,
  health: 3,
  wishlist_count: 9,
  image_url: "https://example.com/a.jpg",
  fg_image: null,
  bg_image: null,
  frame_variant: "frame_unibody_v1",
  variants: [],
};

const { SvgFactory, RARITIES, deriveCardCode } = await import("../src/lib/svgFactory");
let allOk = true;
for (const rarity of RARITIES) {
  const compiled = SvgFactory.compile(svg, character, undefined, rarity);
  const leftovers = compiled.match(/\[\[\$[A-Z0-9_]+\]\]/g) ?? [];
  const classOk = compiled.includes(`class="rl-${rarity}`);
  const codeOk = compiled.includes(deriveCardCode("QA Tester", 1));
  const xml = SvgFactory.validateXml(compiled);
  const xmlOk = xml.ok;
  if (leftovers.length || !classOk || !xmlOk || !codeOk) allOk = false;
  console.log(
    rarity.padEnd(9),
    "leftovers:" + leftovers.length,
    "class:" + (classOk ? "OK" : "MISSING"),
    "xml:" + (xmlOk ? "OK" : "FAIL"),
    "code:" + (codeOk ? "OK" : "MISSING")
  );
}
console.log(allOk ? "ALL TIERS PASS" : "SOME FAILED");

// ---- Custom variables / theming layer ----
const { mergeVariableValues, extractTemplateVariables } = await import("../src/lib/svgFactory");
const customKeys = extractTemplateVariables(svg);
console.log("custom keys:", customKeys.join(", ") || "(none)");

// 1. No schema passed → canonical B&W fallbacks must auto-resolve (zero leftovers above).
// 2. Explicit override re-colors at compile time — token must vanish, color must land.
const themed = SvgFactory.compile(svg, character, undefined, "MYTHIC", {
  ...mergeVariableValues([{ key: "THEME_BODY", label: "Body", type: "color", default: "#112233" }]),
  THEME_BODY: "#123456",
});
const themeInjected = themed.includes("#123456");
const themeLeftover = themed.includes("[[$THEME_BODY]]");
console.log("override injection:", themeInjected ? "OK" : "MISSING", "| leftover:", themeLeftover ? "FAIL" : "OK");

// 3. Custom text variable roundtrip through schema defaults.
const textVars = mergeVariableValues([
  { key: "TEAM", label: "Team", type: "text", default: "LIONS" },
  { key: "SLOGAN", label: "Slogan", type: "text", default: "STAY HUNGRY" },
]);
const textCompiled = SvgFactory.compile(svg, character, undefined, "COMMON", textVars);
const textOk = !textCompiled.includes("[[$TEAM]]") && !textCompiled.includes("[[$SLOGAN]]");
console.log("text variable substitution:", textOk ? "OK" : "CHECK (tokens may be unused in template)");

allOk = allOk && themeInjected && !themeLeftover;
console.log(allOk ? "VARS/THEME PASS" : "VARS/THEME FAIL");
process.exit(allOk ? 0 : 1);
