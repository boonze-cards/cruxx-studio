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
  /** Foreground cutout (transparent PNG) for showcase frames. null → inherit image_url. */
  fg_image: string | null;
  /** Background close-up portrait for showcase frames. null → none (paint-only). */
  bg_image: string | null;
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
  "CHARACTER_ID", "NAME", "NAME_FIRST", "NAME_LAST", "CATEGORY", "CATEGORY_ICON",
  "RARITY", "RARITY_CODE", "VARIANT_NAME", "VARIANT_KEY", "CARD_CODE", "EDITION",
  "IMAGE_URL", "FG_URL", "BG_URL", "FRAME_VARIANT",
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
  "[[$CATEGORY_ICON]]",
  "[[$RARITY]]",
  "[[$RARITY_CODE]]",
  "[[$VARIANT_NAME]]",
  "[[$VARIANT_KEY]]",
  "[[$CARD_CODE]]",
  "[[$EDITION]]",
  "[[$IMAGE_URL]]",
  "[[$FG_URL]]",
  "[[$BG_URL]]",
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
  /** Foreground cutout for showcase frames (falls back to image_url). */
  fg_url: string;
  /** Background close-up portrait ('' → none, paint-only montage). */
  bg_url: string;
  frame_variant: string;
  base_image_url: string;
  /** Frame the print would use: variant override → character default → null */
  frame_target: string;
}

/**
 * CATEGORY_ICON factories — the HUD plaque's AREA icon follows the domain.
 * Values are RAW SVG fragments (token is intentionally NOT escaped) matched
 * against the category string. 24×24 userSpace, drawn in the current fill.
 */
const CATEGORY_ICONS: Array<[RegExp, string]> = [
  [
    /foot|soccer/i,
    `<circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" stroke-width="1.8"/>
     <path d="M 12,6.6 L 16.2,9.7 L 14.6,14.6 L 9.4,14.6 L 7.8,9.7 Z" fill="currentColor"/>
     <path d="M 12,6.6 V 2.8 M 16.2,9.7 L 19.9,8.4 M 14.6,14.6 L 17.1,18.1 M 9.4,14.6 L 6.9,18.1 M 7.8,9.7 L 4.1,8.4" fill="none" stroke="currentColor" stroke-width="1.6"/>`,
  ],
  [
    /cricket/i,
    `<g transform="rotate(-38 10 12)">
       <rect x="6.2" y="2.6" width="5.2" height="13.4" rx="2.2" fill="currentColor"/>
       <path d="M 7.4,16.6 h 2.8 v 3 h -2.8 Z" fill="currentColor"/>
     </g>
     <circle cx="17.4" cy="17" r="3.4" fill="none" stroke="currentColor" stroke-width="1.8"/>
     <path d="M 15.6,15.2 A 2.4 2.4 0 0 1 19.2,15.2" fill="none" stroke="currentColor" stroke-width="1.6"/>`,
  ],
  [
    /act|cinema|film|movie|producer|hollywood/i,
    `<rect x="2.4" y="9" width="12.2" height="9.2" rx="1.6" fill="currentColor"/>
     <path d="M 14.6,12.4 L 21,8.6 V 18.6 L 14.6,14.8 Z" fill="currentColor"/>
     <circle cx="6.2" cy="5.6" r="2.6" fill="currentColor"/>
     <circle cx="12.4" cy="5.6" r="2.2" fill="currentColor"/>
     <path d="M 5,20.6 L 12,20.6 L 8.5,23 Z" fill="currentColor" opacity="0.85"/>`,
  ],
  [
    /music|singer|artist|band/i,
    `<path d="M 9,18.4 A 2.8 2.8 0 1 1 6.2,15.6 V 4.4 L 20,2.4 V 15.8 A 2.8 2.8 0 1 1 17.2,13 V 7.2 L 9,8.6 Z" fill="currentColor"/>`,
  ],
  [
    /basketball/i,
    `<circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" stroke-width="1.8"/>
     <path d="M 2.8,12 H 21.2 M 12,2.8 V 21.2 M 5.2,5.6 C 9,8.8 9,15.2 5.2,18.4 M 18.8,5.6 C 15,8.8 15,15.2 18.8,18.4" fill="none" stroke="currentColor" stroke-width="1.6"/>`,
  ],
  [
    /rac|f1|formula|motor|nascar|imsa|indy|motogp|grand prix|grandprix/i,
    `<path d="M 4.4,21 V 3.4 H 19.6 L 16.6,7.6 19.6,11.8 H 4.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
     <rect x="8.2" y="4.8" width="2.6" height="2.4" fill="currentColor" opacity="0.9"/>
     <rect x="13" y="5.6" width="2.6" height="2.4" fill="currentColor" opacity="0.65"/>
     <rect x="6.6" y="8" width="2.6" height="2.4" fill="currentColor" opacity="0.65"/>
     <rect x="10.8" y="8.6" width="2.6" height="2.4" fill="currentColor" opacity="0.9"/>
     <rect x="15.4" y="9.6" width="2.6" height="2.4" fill="currentColor" opacity="0.9"/>`,
  ],
];

/** Reserve fallback icon: stamped star mark. */
const CATEGORY_ICON_DEFAULT = `<path d="M 12,2.4 L 14.9,8.9 L 22,9.8 L 16.7,14.7 L 18.1,21.8 L 12,18.2 L 5.9,21.8 L 7.3,14.7 L 2,9.8 L 9.1,8.9 Z" fill="currentColor"/>`;

export function categoryIconSvg(category: string): string {
  for (const [re, svg] of CATEGORY_ICONS) {
    if (re.test(category)) return svg;
  }
  return CATEGORY_ICON_DEFAULT;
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
    fg_url: character.fg_image?.trim() || v.image_url?.trim() || character.image_url?.trim() || "",
    bg_url: character.bg_image?.trim() || "",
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
      /* NAME + NAME_FIRST + NAME_LAST are caps by contract — poster art tokens */
      CHARACTER_ID: this.escapeXml(card.character_id),
      NAME: this.escapeXml(card.name.trim().toUpperCase()),
      NAME_FIRST: this.escapeXml((card.name.trim().split(/\s+/)[0] ?? "").toUpperCase()),
      NAME_LAST: this.escapeXml(card.name.trim().split(/\s+/).slice(1).join(" ").toUpperCase()),
      CATEGORY: this.escapeXml(card.category),
      /* Raw icon fragment — matched server-side, never user-entered text */
      CATEGORY_ICON: categoryIconSvg(card.category),
      RARITY: card.rarity,
      RARITY_CODE: card.rarity_code,
      VARIANT_NAME: this.escapeXml(card.variant_name),
      VARIANT_KEY: this.escapeXml(card.variant_key),
      CARD_CODE: this.escapeXml(card.card_code),
      EDITION: card.edition,
      IMAGE_URL: this.escapeXml(card.image_url),
      FG_URL: this.escapeXml(card.fg_url),
      BG_URL: this.escapeXml(card.bg_url),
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
