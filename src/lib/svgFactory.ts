/**
 * Shared SVG token factory. Compiles templates for a (character × variant)
 * target — the card carries only fixed "card things" (identity, code,
 * edition, variant, artwork). Rarity is NOT a stored record attribute:
 * it is a print-time option (any card can carry any tier), and the volatile
 * gameplay data (stats, wishlist counts) never reaches the card.
 *
 * Free of Node/browser-only APIs so it can be imported anywhere.
 */

export type Rarity =
  | "COMMON"
  | "UNCOMMON"
  | "RARE"
  | "EPIC"
  | "LEGENDARY"
  | "MYTHIC";

/** Default tier used when a preview/print site doesn't pick one explicitly. */
export const DEFAULT_PRINT_RARITY: Rarity = "MYTHIC";

import { RARITY_CODES } from "@/lib/rarity";

export const RARITIES: readonly Rarity[] = [
  "COMMON",
  "UNCOMMON",
  "RARE",
  "EPIC",
  "LEGENDARY",
  "MYTHIC",
] as const;

export const isRarity = (value: unknown): value is Rarity =>
  typeof value === "string" && (RARITIES as readonly string[]).includes(value);

/** A character artwork variant, e.g. base, "Wonder Woman", "2023 Championship". */
export interface VariantRecord {
  character_id: string;
  /** Slug, e.g. 'base', 'wonder-woman'. ('character_id', 'variant_key') is the PK. */
  variant_key: string;
  /** Display label printed on the card's variant tab. */
  variant_name: string;
  /** Variant-specific artwork. null → inherit character.image_url. */
  image_url: string | null;
  /** Optional frame template override (template_id). null → inherit default. */
  frame_variant: string | null;
  /** Print code, e.g. 'GG-001'. Auto-derived when empty. */
  card_code: string | null;
  /** Print number; rendered zero-padded (42 → '042'). null → inherit → 1. */
  edition: number | null;
}

export interface CharacterRecord {
  character_id: string;
  name: string;
  category: string;
  /** JSON-encoded array string, e.g. '["a","b"]' */
  tags: string;
  // -- Volatile gameplay data (bot-side, never printed on the card) --
  attack: number;
  defense: number;
  health: number;
  wishlist_count: number;
  // -- Default view (crux parity) --
  image_url: string;
  frame_variant: string;
  /** All artwork variants, always including 'base'. */
  variants: VariantRecord[];
}

/** A concrete print target: one character rendered through one variant. */
export interface CardTarget {
  character: CharacterRecord;
  variant: VariantRecord;
}

export interface TemplateRecord {
  template_id: string;
  name: string;
  description: string;
  target_rarity: string;
  viewbox: string;
  svg_content: string;
  /** Custom variable schema: extra [[[$KEY]]] tokens this template consumes */
  variables: TemplateVariable[];
  created_at: string;
  updated_at: string;
}

/**
 * A custom template variable — the template's own token schema, fully
 * defined by the designer. `key` becomes a `[[$KEY]]` token usable anywhere
 * in the SVG (attributes included); color-type variables are theming fuel.
 */
export interface TemplateVariable {
  /** Uppercase token key, e.g. THEME_BODY / TEAM / SLOGAN */
  key: string;
  /** Human label shown in the editor */
  label: string;
  type: "text" | "color";
  /** Fallback when nothing overrides it */
  default: string;
}

export const VARIABLE_KEY_RE = /^[A-Z][A-Z0-9_]{1,39}$/;

/** Variable keys the factory can fall back to (canonical B&W palette). */
export const THEME_VARIABLES: TemplateVariable[] = [
  { key: "THEME_BODY_DEEP", label: "Body — deepest shade", type: "color", default: "#06070b" },
  { key: "THEME_BODY", label: "Body — base tone", type: "color", default: "#0d0f15" },
  { key: "THEME_HUD", label: "HUD / panel fill", type: "color", default: "#141822" },
  { key: "THEME_EDGE", label: "Chrome edge highlight", type: "color", default: "#e8e8ea" },
];

/** Fixed-card token keys (never resolved through the custom variable layer). */
const BUILTIN_KEYS = new Set([
  "CHARACTER_ID", "NAME", "NAME_FIRST", "NAME_LAST", "CATEGORY", "RARITY", "RARITY_CODE",
  "VARIANT_NAME", "VARIANT_KEY", "CARD_CODE", "EDITION",
  "IMAGE_URL", "FRAME_VARIANT",
]);

/** Extra "custom" keys used by a template body (excluding built-ins). */
export function extractTemplateVariables(svg: string): string[] {
  return [...new Set(
    [...svg.matchAll(TOKEN_PATTERN)]
      .map((m) => m[1])
      .filter((key) => !BUILTIN_KEYS.has(key))
  )];
}

/** Defaults from a schema, ensuring THEME_* keys exist even on legacy data. */
export function mergeVariableValues(
  variables: TemplateVariable[] | null | undefined,
  overrides: Record<string, string> = {}
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const v of THEME_VARIABLES) values[v.key] = v.default;
  if (variables) {
    for (const v of variables) {
      if (v.default !== undefined && v.default !== "") values[v.key] = v.default;
      else if (values[v.key] === undefined) values[v.key] = "";
    }
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) values[key] = value;
  }
  return values;
}

/** Schema to persist on a template (only well-formed entries). */
export function sanitizeVariables(raw: unknown): TemplateVariable[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: TemplateVariable[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const rec = item as Record<string, unknown>;
    const key = String(rec.key ?? "").trim().toUpperCase();
    const type = rec.type === "color" ? "color" : rec.type === "text" ? "text" : null;
    if (!VARIABLE_KEY_RE.test(key) || !type || BUILTIN_KEYS.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      label: String(rec.label ?? key).trim() || key,
      type: type as "text" | "color",
      default: String(rec.default ?? ""),
    });
  }
  return out;
}

/** Fallback values for theme tokens when a compile site passes no schema */
const THEME_FALLBACKS: Record<string, string> = Object.freeze(
  Object.fromEntries(THEME_VARIABLES.map((v) => [v.key, v.default]))
);

/** Placeholder artwork injected when a target has no image_url. */
const NO_ARTWORK =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 750 1050">` +
      `<rect width="750" height="1050" fill="#1A1D27"/>` +
      `<text x="375" y="525" fill="#64748b" font-family="sans-serif" font-size="28" font-weight="700" text-anchor="middle" dominant-baseline="middle">NO ARTWORK</text>` +
      `</svg>`
  );

/**
 * Card-things token dictionary. Volatile data (ATTACK/DEFENSE/HEALTH/
 * WISHLIST_COUNT) is intentionally absent — cards only carry fixed identity
 * and print bookkeeping.
 */
export const TOKENS: readonly string[] = [
  "[[$CHARACTER_ID]]",
  "[[$NAME]]",
  "[[$NAME_FIRST]]",
  "[[$NAME_LAST]]",
  "[[$CATEGORY]]",
  "[[$RARITY]]",
  "[[$RARITY_CODE]]",
  "[[$VARIANT_NAME]]",
  "[[$VARIANT_KEY]]",
  "[[$CARD_CODE]]",
  "[[$EDITION]]",
  "[[$IMAGE_URL]]",
  "[[$FRAME_VARIANT]]",
] as const;

export const TOKEN_PATTERN = /\[\[\$([A-Z0-9_]+)\]\]/g;

/** Resolved, compile-ready projection of a card target. */
export interface ResolvedCard {
  character_id: string;
  name: string;
  category: string;
  tags: string;
  rarity: Rarity;
  rarity_code: string;
  variant_key: string;
  variant_name: string;
  card_code: string;
  edition: string; // zero-padded, e.g. '042'
  image_url: string;
  frame_variant: string;
  base_image_url: string;
  /** Frame the print would use: variant override → character default → null */
  frame_target: string;
}

/** Name initials used for card codes: 'Gal Gadot' → 'GG', 'Verstappen' → 'VE'. */
function nameInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "XX";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

/** 'Gal Gadot', 2 → 'GG-002' */
export function deriveCardCode(name: string, index: number): string {
  return `${nameInitials(name)}-${String(Math.max(1, index)).padStart(3, "0")}`;
}

function padEdition(edition: number | null | undefined): string {
  return String(Math.max(0, Math.round(Number(edition ?? 1)))).padStart(3, "0");
}

/**
 * Merge a (character, variant) pair into the values a template sees.
 * Resolution rules:
 *   rarity        = printRarity?? MYTHIC — a print option, never stored
 *   image_url     = variant.image_url ?? character.image_url ?? placeholder
 *   frame_target  = variant.frame_variant ?? character.frame_variant ?? ''
 *   card_code     = variant.card_code ?? derived (initials + variant rank)
 *   variant_name  = variant.variant_name ?? 'BASE' (title-cased label)
 */
export function resolveCard(
  character: CharacterRecord,
  variant?: VariantRecord | null,
  printRarity: Rarity = DEFAULT_PRINT_RARITY
): ResolvedCard {
  const key = (variant?.variant_key ?? "").trim() || "base";
  const v: VariantRecord = variant ?? {
    character_id: character.character_id,
    variant_key: key,
    variant_name: "Base",
    image_url: null,
    frame_variant: null,
    card_code: null,
    edition: null,
  };

  const rarity = printRarity;
  const cardCode =
    v.card_code?.trim() ||
    (() => {
      // Rank of this variant among the character's variants (1-based)
      const list = [...character.variants].sort((a, b) =>
        a.variant_key.localeCompare(b.variant_key)
      );
      const rank = Math.max(1, list.findIndex((x) => x.variant_key === key) + 1);
      return deriveCardCode(character.name, rank);
    })();
  const variantLabel =
    key === "base" && !v.variant_name?.trim()
      ? "BASE"
      : (v.variant_name?.trim() || key.replace(/[-_]+/g, " ")).toUpperCase();

  return {
    character_id: character.character_id,
    name: character.name,
    category: character.category,
    tags: character.tags,
    rarity,
    rarity_code: RARITY_CODE[rarity] ?? RARITY_CODE.COMMON,
    variant_key: key,
    variant_name: variantLabel,
    card_code: cardCode,
    edition: padEdition(v.edition),
    image_url: v.image_url?.trim() || character.image_url?.trim() || NO_ARTWORK,
    frame_variant: v.frame_variant?.trim() || character.frame_variant?.trim() || "",
    base_image_url: character.image_url?.trim() || "",
    frame_target:
      v.frame_variant?.trim() || character.frame_variant?.trim() || "",
  };
}

/** Rarity → coin code shortcut map lives in `src/lib/rarity.ts` (RARITY_CODES). */
const RARITY_CODE: Record<Rarity, string> = RARITY_CODES;

/**
 * Picks the frame template for a print:
 *   1. explicit frame override (template_id) on the record always wins
 *   2. else the template designed FOR this print tier (target_rarity = rarity)
 *   3. else the ALL-rarity general template
 *   4. else the first template available
 * This is what lets designers craft rarity-specific frames — compile a card
 * at MYTHIC and a `target_rarity: MYTHIC` frame is preferred automatically.
 */
export function pickTemplateFor(
  templates: TemplateRecord[],
  frameTarget: string,
  printRarity: Rarity = DEFAULT_PRINT_RARITY
): TemplateRecord | null {
  if (templates.length === 0) return null;
  const byId = new Map(templates.map((t) => [t.template_id, t] as const));
  return (
    (frameTarget && byId.get(frameTarget)) ||
    templates.find((t) => t.target_rarity === printRarity) ||
    templates.find((t) => t.target_rarity === "ALL") ||
    templates[0]
  );
}

export class SvgFactory {
  /** Sanitizes strings for XML text nodes and attribute safety */
  public static escapeXml(unsafe: string): string {
    return unsafe.replace(/[<>&'"]/g, (c) => {
      switch (c) {
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case "&":
          return "&amp;";
        case "'":
          return "&apos;";
        case '"':
          return "&quot;";
        default:
          return c;
      }
    });
  }

  /**
   * Compiles a template against a (character × variant) target and print
   * tier. Tokens outside the fixed card set resolve through the custom
   * variable layer: `custom` values (schema defaults merged with overrides)
   * → canonical theme fallbacks → "" so unmatched tokens never leak through.
   */
  public static compile(
    svgTemplate: string,
    character: CharacterRecord,
    variant?: VariantRecord | null,
    printRarity: Rarity = DEFAULT_PRINT_RARITY,
    custom?: Record<string, string>
  ): string {
    if (!svgTemplate) return "";
    const card = resolveCard(character, variant, printRarity);

    const tokens: Record<string, string> = {
      CHARACTER_ID: this.escapeXml(card.character_id),
      NAME: this.escapeXml(card.name),
      /* Display-name tokens are caps by contract — they exist for poster-style art */
      NAME_FIRST: this.escapeXml((card.name.trim().split(/\s+/)[0] ?? "").toUpperCase()),
      NAME_LAST: this.escapeXml(card.name.trim().split(/\s+/).slice(1).join(" ").toUpperCase()),
      CATEGORY: this.escapeXml(card.category),
      RARITY: card.rarity,
      RARITY_CODE: card.rarity_code,
      VARIANT_NAME: this.escapeXml(card.variant_name),
      VARIANT_KEY: this.escapeXml(card.variant_key),
      CARD_CODE: this.escapeXml(card.card_code),
      EDITION: card.edition,
      IMAGE_URL: this.escapeXml(card.image_url),
      FRAME_VARIANT: this.escapeXml(card.frame_variant),
    };

    return svgTemplate.replace(TOKEN_PATTERN, (match, key: string) => {
      if (tokens[key] !== undefined) return tokens[key];
      if (custom && custom[key] !== undefined) return this.escapeXml(custom[key]);
      if (THEME_FALLBACKS[key] !== undefined) return THEME_FALLBACKS[key];
      return "";
    });
  }

  /** Tokens actually used in a template, for the editor's chip panel */
  public static usedTokens(svgTemplate: string): string[] {
    const keys = new Set<string>();
    for (const match of svgTemplate.matchAll(TOKEN_PATTERN)) {
      keys.add(match[0]);
    }
    return [...keys];
  }

  /** Best-effort XML well-formedness check for the editor's validation panel */
  public static validateXml(svg: string): { ok: boolean; error?: string } {
    if (!svg.trim()) return { ok: false, error: "Template is empty" };
    if (typeof window === "undefined" || typeof DOMParser === "undefined") {
      return { ok: true };
    }
    try {
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
      const failure = doc.querySelector("parsererror");
      if (failure) {
        return { ok: false, error: failure.textContent?.slice(0, 300) ?? "Malformed XML" };
      }
      return { ok: doc.documentElement?.nodeName === "svg" };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  }
}

/**
 * Canonical starter template — the "Obsidian Unibody" card (strict
 * black &amp; white: carbon-fiber matte body, silver cyber frames, hex crest
 * shield loaded with the per-drop colored rarity code, monochrome artwork
 * port with HUD corners and a lower info plaque: name, category pill,
 * holographic silver variant line, unit/edition strip). Rarity is volatile —
 * decided when the card drops — so only the rarity label carries color,
 * driven by the [[$RARITY]] token through the .rl-* class map below.
 */
export const CANONICAL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 750 1050" width="750" height="1050">
  <style>
    /* Volatile rarity label colors — one class per tier, keyed by [[$RARITY]] */
    .rl-COMMON { fill: #8a94ad; }
    .rl-UNCOMMON { fill: #2ee66b; }
    .rl-RARE { fill: #3d9bff; }
    .rl-EPIC { fill: #b26bff; }
    .rl-LEGENDARY { fill: #ffb020; }
    .rl-MYTHIC { fill: #ff4d6d; }
  </style>
  <defs>
    <!-- Micro Carbon-Fiber Weave Texture Pattern -->
    <pattern id="carbonPattern" width="10" height="10" patternUnits="userSpaceOnUse">
      <rect width="10" height="10" fill="[[$THEME_BODY]]"/>
      <polygon points="0,0 5,0 0,5" fill="[[$THEME_HUD]]"/>
      <polygon points="5,5 10,5 5,10" fill="[[$THEME_HUD]]"/>
      <polygon points="5,0 10,5 10,0" fill="[[$THEME_BODY]]"/>
      <polygon points="0,5 5,10 0,10" fill="[[$THEME_BODY]]"/>
    </pattern>

    <!-- Perspective Grid Texture Overlay -->
    <pattern id="cyberGridPattern" width="35" height="35" patternUnits="userSpaceOnUse">
      <path d="M 35 0 L 0 0 0 35" fill="none" stroke="#ffffff" stroke-width="0.95" stroke-opacity="0.16"/>
      <circle cx="0" cy="0" r="1.25" fill="#ffffff" fill-opacity="0.3"/>
    </pattern>

    <!-- Chrome Foil Gradient (monochrome) -->
    <linearGradient id="holoFoilGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="28%" stop-color="#c8ccd4"/>
      <stop offset="55%" stop-color="#9298a4"/>
      <stop offset="80%" stop-color="#e6e8ee"/>
      <stop offset="100%" stop-color="#ffffff"/>
    </linearGradient>

    <!-- Silver Glowing Border Gradient -->
    <linearGradient id="cyberBorderGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f2f3f5"/>
      <stop offset="38%" stop-color="#b9bdc6"/>
      <stop offset="70%" stop-color="#83888f"/>
      <stop offset="100%" stop-color="#f2f3f5"/>
    </linearGradient>

    <!-- Card Rim Edge Gradient -->
    <linearGradient id="cardRimGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#4a4a4e"/>
      <stop offset="25%" stop-color="#d0d3d8" stop-opacity="0.8"/>
      <stop offset="50%" stop-color="#97979c" stop-opacity="0.6"/>
      <stop offset="75%" stop-color="#d0d3d8" stop-opacity="0.8"/>
      <stop offset="100%" stop-color="#2e2e31"/>
    </linearGradient>

    <!-- Info Plaque Gradient -->
    <linearGradient id="plaqueGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="[[$THEME_HUD]]" stop-opacity="0.95"/>
      <stop offset="40%" stop-color="[[$THEME_BODY]]" stop-opacity="0.97"/>
      <stop offset="100%" stop-color="[[$THEME_BODY_DEEP]]" stop-opacity="0.99"/>
    </linearGradient>

    <!-- Text &amp; Line Neon Glow Filter -->
    <filter id="neonGlowFilter" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="4.4" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>

    <!-- Specular Sheen Gradient for 3D tilt -->
    <linearGradient id="cardSheenGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="45%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="50%" stop-color="#ffffff" stop-opacity="0.28"/>
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>

    <!-- Card Outer Corner Clip Path -->
    <clipPath id="cardClip">
      <rect x="0" y="0" width="750" height="1050" rx="42" ry="42"/>
    </clipPath>

    <!-- Inner Artwork Frame Clip -->
    <clipPath id="artFrameClip">
      <path d="M 50,107.5 L 700,107.5 A 17.5,17.5 0 0 1 717.5,125 L 717.5,875 A 17.5,17.5 0 0 1 700,892.5 L 50,892.5 A 17.5,17.5 0 0 1 32.5,875 L 32.5,125 A 17.5,17.5 0 0 1 50,107.5 Z"/>
    </clipPath>
  </defs>

  <g clip-path="url(#cardClip)">
    <!-- 1. Dark Carbon Matte Base -->
    <rect x="0" y="0" width="750" height="1050" fill="url(#carbonPattern)"/>

    <!-- Inner Radial Shadow -->
    <radialGradient id="vignetteGrad" cx="50%" cy="45%" r="65%">
      <stop offset="0%" stop-color="#1b2238" stop-opacity="0.35"/>
      <stop offset="70%" stop-color="[[$THEME_BODY_DEEP]]" stop-opacity="0.85"/>
      <stop offset="100%" stop-color="[[$THEME_BODY_DEEP]]" stop-opacity="0.98"/>
    </radialGradient>
    <rect x="0" y="0" width="750" height="1050" fill="url(#vignetteGrad)"/>

    <!-- 2. Holographic Outer Edge Foiling -->
    <rect x="6" y="6" width="738" height="1038" rx="38" ry="38" fill="none" stroke="url(#cardRimGrad)" stroke-width="3"/>
    <rect x="27.5" y="27.5" width="695" height="995" rx="25" ry="25" fill="none" stroke="#222b40" stroke-width="1.5" stroke-opacity="0.7"/>

    <!-- 3. ARTWORK PORT (Character Artwork with Overlays) -->
    <g clip-path="url(#artFrameClip)">
      <!-- Dark backing -->
      <rect x="25" y="100" width="700" height="800" fill="[[$THEME_BODY_DEEP]]"/>

      <!-- Perspective Grid Floor Behind Artwork -->
      <rect x="25" y="107.5" width="700" height="787.5" fill="url(#cyberGridPattern)"/>
      <g stroke="#ffffff" stroke-opacity="0.18" stroke-width="1.25">
        <line x1="375" y1="525" x2="25" y2="900"/>
        <line x1="375" y1="525" x2="137.5" y2="900"/>
        <line x1="375" y1="525" x2="275" y2="900"/>
        <line x1="375" y1="525" x2="475" y2="900"/>
        <line x1="375" y1="525" x2="612.5" y2="900"/>
        <line x1="375" y1="525" x2="725" y2="900"/>
        <line x1="37.5" y1="650" x2="712.5" y2="650"/>
        <line x1="37.5" y1="719" x2="712.5" y2="719"/>
        <line x1="37.5" y1="794" x2="712.5" y2="794"/>
      </g>

      <!-- CHARACTER ARTWORK (variant-specific, inherited when blank) -->
      <g id="artTransformGroup" transform="translate(0, 0) scale(1) translate(0, 0)">
        <image id="cardMainImage" x="32.5" y="107.5" width="685" height="785" preserveAspectRatio="xMidYMid slice" href="[[$IMAGE_URL]]"/>
      </g>

      <!-- Digital Atmospheric Vignette &amp; Color Grade Overlay -->
      <radialGradient id="artAuraOverlay" cx="50%" cy="40%" r="55%">
        <stop offset="45%" stop-color="#000000" stop-opacity="0"/>
        <stop offset="85%" stop-color="#26262b" stop-opacity="0.3"/>
        <stop offset="100%" stop-color="[[$THEME_BODY_DEEP]]" stop-opacity="0.75"/>
      </radialGradient>
      <rect x="32.5" y="107.5" width="685" height="785" fill="url(#artAuraOverlay)" pointer-events="none"/>

      <!-- Monochrome HUD Corner Coordinates -->
      <g font-family="'JetBrains Mono', 'SF Mono', 'Fira Code', 'Courier New', monospace" font-size="10" fill="#ffffff" opacity="0.55">
        <text x="52.5" y="140">SYS.LOC // 35.6895N 139.6917E</text>
        <text x="52.5" y="156">VOID_SYNC // 99.84%</text>
      </g>
    </g>

    <!-- 4. INNER SILVER CYBER BRACKETS -->
    <path d="M 32.5,175 L 32.5,122.5 A 15,15 0 0 1 47.5,107.5 L 200,107.5" fill="none" stroke="[[$THEME_EDGE]]" stroke-width="3" stroke-linecap="round"/>
    <path d="M 717.5,225 L 717.5,122.5 A 15,15 0 0 0 702.5,107.5 L 637.5,107.5" fill="none" stroke="[[$THEME_EDGE]]" stroke-width="3" stroke-linecap="round"/>
    <path d="M 32.5,800 L 32.5,852.5 A 15,15 0 0 0 47.5,867.5 L 100,867.5" fill="none" stroke="[[$THEME_EDGE]]" stroke-width="2.5" stroke-opacity="0.8"/>
    <path d="M 717.5,800 L 717.5,852.5 A 15,15 0 0 1 702.5,867.5 L 650,867.5" fill="none" stroke="[[$THEME_EDGE]]" stroke-width="2.5" stroke-opacity="0.8"/>

    <!-- 5. TOP LEFT: CARD CODE -->
    <g id="headerCardCode" transform="translate(52.5, 75)">
      <text id="svgCardCode" x="0" y="0" font-family="'JetBrains Mono', 'SF Mono', 'Fira Code', 'Courier New', monospace" font-size="27" font-weight="700" letter-spacing="4" fill="#f5f5f5" filter="url(#neonGlowFilter)">[[$CARD_CODE]]</text>
      <line x1="0" y1="10" x2="200" y2="10" stroke="[[$THEME_EDGE]]" stroke-width="1.9" stroke-opacity="0.5"/>
    </g>

    <!-- 6. TOP RIGHT: SHIELD CREST + VOLATILE RARITY LABEL -->
    <g id="rarityBadge" transform="translate(612.5, 27.5)">
      <!-- Dropdown Shield Shape -->
      <path d="M 0,0 L 95,0 L 95,120 L 47.5,152.5 L 0,120 Z" fill="[[$THEME_BODY]]" stroke="url(#cyberBorderGrad)" stroke-width="3"/>

      <!-- Sacred Geometry / Polyhedral Infinity Glyph -->
      <g transform="translate(47.5, 70)">
        <!-- Outer Hexagon -->
        <polygon points="0,-37.5 32.5,-18.75 32.5,18.75 0,37.5 -32.5,18.75 -32.5,-18.75" fill="none" stroke="url(#holoFoilGrad)" stroke-width="2.5"/>
        <!-- Inner Hexagon -->
        <polygon points="0,-27.5 23.75,-13.75 23.75,13.75 0,27.5 -23.75,13.75 -23.75,-13.75" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-opacity="0.8"/>
        <!-- Interlocking Triangles -->
        <polygon points="0,-31.25 27,15.6 -27,15.6" fill="none" stroke="url(#holoFoilGrad)" stroke-width="2.25"/>
        <polygon points="0,31.25 27,-15.6 -27,-15.6" fill="none" stroke="url(#holoFoilGrad)" stroke-width="2.25"/>
        <!-- Central Core Diamond -->
        <polygon points="0,-8.75 8.75,0 0,8.75 -8.75,0" fill="#f5f5f5"/>
      </g>

      <!-- RARITY LABEL — the only colored element; keyed off the volatile [[$RARITY]] tier -->
      <text id="svgRarityCode" x="47.5" y="139" text-anchor="middle" font-family="'JetBrains Mono', 'SF Mono', 'Fira Code', 'Courier New', monospace" font-size="14.5" font-weight="700" letter-spacing="2" fill="#f5f5f5" class="rl-[[$RARITY]]" filter="url(#neonGlowFilter)">[[$RARITY_CODE]]</text>
    </g>

    <!-- 7. LOWER MAIN INFO PLAQUE -->
    <g id="infoPlaqueGroup" transform="translate(52.5, 665)">
      <!-- Border Glow Frame -->
      <rect x="0" y="0" width="645" height="322.5" rx="27.5" ry="27.5" fill="none" stroke="url(#cyberBorderGrad)" stroke-width="3.75" filter="url(#neonGlowFilter)"/>

      <!-- Dark Frosted Plate Background -->
      <rect x="2.5" y="2.5" width="640" height="317.5" rx="25" ry="25" fill="url(#plaqueGrad)" stroke="#222b40" stroke-width="1.5"/>

      <!-- Subtle Specular Edge Accent -->
      <line x1="27.5" y1="15" x2="617.5" y2="15" stroke="#ffffff" stroke-opacity="0.15" stroke-width="1.9"/>

      <!-- NAME (Main Header) -->
      <text id="svgName" x="322.5" y="72.5" text-anchor="middle" font-family="'Orbitron', 'Arial Black', 'Segoe UI', sans-serif" font-size="42" font-weight="900" letter-spacing="5" fill="#ffffff" filter="url(#neonGlowFilter)">[[$NAME]]</text>

      <!-- CATEGORY (Silver Pill Badge) -->
      <g id="categoryBadgeGroup" transform="translate(322.5, 120)">
        <rect id="svgPillBg" x="-267.5" y="-21" width="535" height="35" rx="17.5" ry="17.5" fill="[[$THEME_BODY]]" stroke="[[$THEME_EDGE]]" stroke-width="2"/>
        <text id="svgCategory" x="0" y="7" text-anchor="middle" font-family="'Rajdhani', 'Segoe UI', sans-serif" font-size="18" font-weight="700" letter-spacing="2.5" fill="#f0f0f2" style="text-transform: uppercase">[[$CATEGORY]]</text>
      </g>

      <!-- VARIANT NAME (Italic Chrome Subtitle) -->
      <text id="svgVariant" x="322.5" y="185" text-anchor="middle" font-family="'Chakra Petch', 'Segoe UI', sans-serif" font-style="italic" font-size="25" font-weight="700" letter-spacing="2.5" fill="url(#holoFoilGrad)">[[$VARIANT_NAME]]</text>

      <!-- Center Hairline Divider -->
      <line x1="42.5" y1="212.5" x2="602.5" y2="212.5" stroke="#2a2a2e" stroke-width="1.9"/>
      <line x1="275" y1="212.5" x2="370" y2="212.5" stroke="[[$THEME_EDGE]]" stroke-width="2.5"/>

      <!-- UNIT STRIP (identity + edition, card tokens only) -->
      <text id="svgSkillLabel" x="47.5" y="250" font-family="'JetBrains Mono', 'SF Mono', 'Fira Code', 'Courier New', monospace" font-size="15" font-weight="700" fill="#c9c9ce" letter-spacing="0.6">UNIT [[$CHARACTER_ID]] — EDITION #[[$EDITION]]</text>
    </g>

    <!-- 8. HOLOGRAPHIC SPECULAR FOIL OVERLAY -->
    <rect id="cardSheen" x="0" y="0" width="750" height="1050" fill="url(#cardSheenGrad)" pointer-events="none" style="mix-blend-mode: overlay; opacity: 0.85;"/>
  </g>
</svg>`;
