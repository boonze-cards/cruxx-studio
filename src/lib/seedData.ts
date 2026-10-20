import type { CharacterRecord, VariantRecord } from "@/lib/svgFactory";
import { SHOWCASE_SVG, SHOWCASE_VARIABLES } from "@/lib/showcaseSvg";
import { deriveCardCode } from "@/lib/svgFactory";

/**
 * First-boot roster: the poster references (KG · AB · GG).
 * Every character always has a 'base' variant; fg_image / bg_image reference
 * media stored IN THE DATABASE (see the media table + /api/media uploads) —
 * drop-in generated from the reference posters. Rarity is intentionally
 * absent: it is a print-time option, chosen per drop, never stored.
 */

interface SeedCharacter extends CharacterRecord {
  variants: SeedVariant[];
}

interface SeedVariant extends VariantRecord {
  character_id: string;
}

function seededVariant(
  character_id: string,
  name: string,
  variant_key: string,
  variant_name: string,
  index: number,
  extras: Partial<VariantRecord> = {}
): SeedVariant {
  return {
    character_id,
    variant_key,
    variant_name,
    image_url: null,
    frame_variant: null,
    card_code: deriveCardCode(name, index),
    edition: index,
    ...extras,
  };
}

export const SEED_CHARACTERS: SeedCharacter[] = [
  {
    character_id: "char_kylian_mbappe",
    name: "Kylian Mbappé",
    category: "Football",
    tags: '["Real Madrid","France","Striker"]',
    attack: 97,
    defense: 76,
    health: 90,
    image_url: "",
    fg_image: "/api/media/smp_mbappe_fg",
    bg_image: "/api/media/smp_mbappe_bg",
    frame_variant: "",
    wishlist_count: 8421,
    variants: [seededVariant("char_kylian_mbappe", "Kylian Mbappé", "base", "Base", 1)],
  },
  {
    character_id: "char_ab_de_villiers",
    name: "AB de Villiers",
    category: "Cricket",
    tags: '["South Africa","360","Mr.360"]',
    attack: 95,
    defense: 78,
    health: 88,
    image_url: "",
    fg_image: "/api/media/smp_ab_fg",
    bg_image: "/api/media/smp_ab_bg",
    frame_variant: "",
    wishlist_count: 7633,
    variants: [seededVariant("char_ab_de_villiers", "AB de Villiers", "base", "Base", 1)],
  },
  {
    character_id: "char_gal_gadot",
    name: "Gal Gadot",
    category: "Actor",
    tags: '["Wonder Woman","Cinema","DC"]',
    attack: 88,
    defense: 84,
    health: 90,
    image_url: "",
    fg_image: "/api/media/smp_gal_fg",
    bg_image: "/api/media/smp_gal_bg",
    frame_variant: "",
    wishlist_count: 6440,
    variants: [seededVariant("char_gal_gadot", "Gal Gadot", "base", "Base", 1)],
  },
  {
    character_id: "char_max_verstappen",
    name: "Max Verstappen",
    category: "Racing",
    tags: '["F1","Red Bull","Oracle"]',
    attack: 99,
    defense: 82,
    health: 91,
    image_url: "",
    fg_image: "/api/media/smp_max_fg",
    bg_image: "/api/media/smp_max_bg",
    frame_variant: "",
    wishlist_count: 9312,
    variants: [seededVariant("char_max_verstappen", "Max Verstappen", "base", "Base", 1)],
  },
  {
    character_id: "char_dua_lipa",
    name: "Dua Lipa",
    category: "Music",
    tags: '["Pop","Radical Optimism","Future Nostalgia"]',
    attack: 92,
    defense: 80,
    health: 96,
    image_url: "",
    fg_image: "/api/media/smp_dua_fg",
    bg_image: "/api/media/smp_dua_bg",
    frame_variant: "",
    wishlist_count: 8875,
    variants: [seededVariant("char_dua_lipa", "Dua Lipa", "base", "Base", 1)],
  },
];

/** THE primary frame — poster-style showcase montage. */
export const SEED_TEMPLATE_SHOWCASE = {
  template_id: "frame_showcase_v1",
  name: "Crimson Showcase Montage",
  description:
    "Primary poster frame: aged paper with burnt edges, torn paint bands (ACCENT / ACCENT_2), a duotone close-up bleeding into the paint (bg_image), the standing cutout (fg_image, transparent PNG — falls back to artwork as a torn print), giant distressed caps name and a chamfered ink plaque (AREA with the domain icon, VARIANT, EDITION, CARDCODE in CODE cyan).",
  target_rarity: "ALL",
  viewbox: "0 0 750 1050",
  variables: SHOWCASE_VARIABLES,
  svg_content: SHOWCASE_SVG,
};

/** Every template ensured on boot. */
export const SEED_TEMPLATES = [SEED_TEMPLATE_SHOWCASE];

/** Frames removed by migration (stat-box era + the old unibody). */
export const RETIRED_TEMPLATE_IDS = ["frame_unibody_v1", "frame_mythic_v1"];
