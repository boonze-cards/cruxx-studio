import type { CharacterRecord, VariantRecord } from "@/lib/svgFactory";
import { CANONICAL_SVG, THEME_VARIABLES, deriveCardCode } from "@/lib/svgFactory";
import { SHOWCASE_SVG, SHOWCASE_VARIABLES } from "@/lib/showcaseSvg";

/**
 * First-boot roster: real-world stars + variant drops.
 * Every character always has a 'base' variant; extras carry their own
 * artwork, card code, edition and (optionally) frame overrides.
 * `image_url` fields are placeholder artwork — edit any record to point at
 * real portrait URLs. Rarity is intentionally absent: it is a print-time
 * option, chosen per drop (bot-side drop rarity index), never stored.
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
    character_id: "char_gal_gadot",
    name: "Gal Gadot",
    category: "Actor & Producer",
    tags: '["Wonder-Woman","Cinema","DC"]',
    attack: 88,
    defense: 84,
    health: 90,
    image_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/38/Gal_Gadot_by_Gage_Skidmore_3.jpg/1280px-Gal_Gadot_by_Gage_Skidmore_3.jpg",
    frame_variant: "frame_unibody_v1",
    wishlist_count: 5127,
    variants: [
      seededVariant("char_gal_gadot", "Gal Gadot", "base", "Base", 1),
      seededVariant("char_gal_gadot", "Gal Gadot", "wonder-woman", "Wonder Woman", 2),
    ],
  },
  {
    character_id: "char_max_verstappen",
    name: "Max Verstappen",
    category: "Motorsport",
    tags: '["F1","Red-Bull","Champion"]',
    attack: 96,
    defense: 88,
    health: 90,
    image_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/5/52/2024-08-25_Motorsport%2C_Formel_1%2C_Gro%C3%9Fer_Preis_der_Niederlande_2024_STP_3973_by_Stepro_%28medium_crop%29.jpg/1280px-2024-08-25_Motorsport%2C_Formel_1%2C_Gro%C3%9Fer_Preis_der_Niederlande_2024_STP_3973_by_Stepro_%28medium_crop%29.jpg",
    frame_variant: "frame_unibody_v1",
    wishlist_count: 6210,
    variants: [
      seededVariant("char_max_verstappen", "Max Verstappen", "base", "Base", 1),
      seededVariant("char_max_verstappen", "Max Verstappen", "championship-2023", "2023 Championship", 2, {
        image_url: "https://upload.wikimedia.org/wikipedia/commons/7/75/Max_Verstappen_2017_Malaysia_3.jpg",
        edition: 333,
      }),
    ],
  },
  {
    character_id: "char_lionel_messi",
    name: "Lionel Messi",
    category: "Football",
    tags: '["GOAT","Barca","World-Cup"]',
    attack: 98,
    defense: 80,
    health: 96,
    image_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c8/Leo_Messi_Argentina_v_Egypt_7_July_2026-1.jpg/1280px-Leo_Messi_Argentina_v_Egypt_7_July_2026-1.jpg",
    frame_variant: "frame_unibody_v1",
    wishlist_count: 9877,
    variants: [
      seededVariant("char_lionel_messi", "Lionel Messi", "base", "Base", 1),
      seededVariant("char_lionel_messi", "Lionel Messi", "world-cup-2022", "World Cup 2022", 2, {
        image_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2e/Argentina_3-3_Francia_-_Copa_Mundial_2022_-_Montiel_patea_el_penal_de_la_victoria.jpg/1280px-Argentina_3-3_Francia_-_Copa_Mundial_2022_-_Montiel_patea_el_penal_de_la_victoria.jpg",
        edition: 822,
      }),
    ],
  },
  {
    character_id: "char_ab_devilliers",
    name: "AB de Villiers",
    category: "Cricket",
    tags: '["360","Mr-360","RCB","Legend"]',
    attack: 97,
    defense: 74,
    health: 92,
    image_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/40/AB_de_Villiers_2.jpg/1280px-AB_de_Villiers_2.jpg",
    frame_variant: "frame_unibody_v1",
    wishlist_count: 4821,
    variants: [seededVariant("char_ab_devilliers", "AB de Villiers", "base", "Base", 1)],
  },
  {
    character_id: "char_cristiano_ronaldo",
    name: "Cristiano Ronaldo",
    category: "Football",
    tags: '["CR7","Goat","Siuuu"]',
    attack: 99,
    defense: 78,
    health: 97,
    image_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/26/Cristiano_Ronaldo_Croatia_v_Portugal_2_July_2026-075_%28cropped%29.jpg/1280px-Cristiano_Ronaldo_Croatia_v_Portugal_2_July_2026-075_%28cropped%29.jpg",
    frame_variant: "frame_unibody_v1",
    wishlist_count: 9948,
    variants: [seededVariant("char_cristiano_ronaldo", "Cristiano Ronaldo", "base", "Base", 1)],
  },
  {
    character_id: "char_dua_lipa",
    name: "Dua Lipa",
    category: "Music",
    tags: '["Pop","Dance","Levitating"]',
    attack: 88,
    defense: 80,
    health: 95,
    image_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/6/66/Dua_Lipa-69798_%28cropped%29.jpg/1280px-Dua_Lipa-69798_%28cropped%29.jpg",
    frame_variant: "frame_unibody_v1",
    wishlist_count: 7395,
    variants: [
      seededVariant("char_dua_lipa", "Dua Lipa", "base", "Base", 1),
      seededVariant("char_dua_lipa", "Dua Lipa", "studio-session", "Studio Session", 2, {
        edition: 444,
      }),
    ],
  },
  {
    character_id: "char_megan_fox",
    name: "Megan Fox",
    category: "Film",
    tags: '["Transformers","Actor","Iconic"]',
    attack: 82,
    defense: 85,
    health: 89,
    image_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a8/Megan_Fox_-_Jennifer%27s_Body.jpg/1280px-Megan_Fox_-_Jennifer%27s_Body.jpg",
    frame_variant: "frame_unibody_v1",
    wishlist_count: 5127,
    variants: [seededVariant("char_megan_fox", "Megan Fox", "base", "Base", 1)],
  },
  {
    character_id: "char_usain_bolt",
    name: "Usain Bolt",
    category: "Athletics",
    tags: '["Lightning","100m","World-Record"]',
    attack: 95,
    defense: 70,
    health: 94,
    image_url: "https://upload.wikimedia.org/wikipedia/commons/c/c3/Usain_Bolt_smiling_Berlin_2009.JPG",
    frame_variant: "frame_unibody_v1",
    wishlist_count: 6088,
    variants: [seededVariant("char_usain_bolt", "Usain Bolt", "base", "Base", 1)],
  },
  {
    character_id: "char_serena_williams",
    name: "Serena Williams",
    category: "Tennis",
    tags: '["Grand-Slam","Champion","Queen"]',
    attack: 97,
    defense: 90,
    health: 93,
    image_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/9/98/Serena-Smiling-2020.png/1280px-Serena-Smiling-2020.png",
    frame_variant: "frame_unibody_v1",
    wishlist_count: 5701,
    variants: [seededVariant("char_serena_williams", "Serena Williams", "base", "Base", 1)],
  },
  {
    character_id: "char_virat_kohli",
    name: "Virat Kohli",
    category: "Cricket",
    tags: '["King-Kohli","Chase-Master","RCB"]',
    attack: 95,
    defense: 82,
    health: 91,
    image_url: "https://upload.wikimedia.org/wikipedia/commons/e/ef/Virat_Kohli_during_the_India_vs_Aus_4th_Test_match_at_Narendra_Modi_Stadium_on_09_March_2023.jpg",
    frame_variant: "frame_unibody_v1",
    wishlist_count: 8150,
    variants: [seededVariant("char_virat_kohli", "Virat Kohli", "base", "Base", 1)],
  },
  {
    character_id: "char_lewis_hamilton",
    name: "Lewis Hamilton",
    category: "Motorsport",
    tags: '["F1","Mercedes","7x-Champion"]',
    attack: 94,
    defense: 91,
    health: 90,
    image_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d3/Prime_Minister_Keir_Starmer_meets_Sir_Lewis_Hamilton_%2854566928382%29_%28cropped%29.jpg/1280px-Prime_Minister_Keir_Starmer_meets_Sir_Lewis_Hamilton_%2854566928382%29_%28cropped%29.jpg",
    frame_variant: "frame_unibody_v1",
    wishlist_count: 5590,
    variants: [seededVariant("char_lewis_hamilton", "Lewis Hamilton", "base", "Base", 1)],
  },
  {
    character_id: "char_lebron_james",
    name: "LeBron James",
    category: "Basketball",
    tags: '["King-James","Lakers","All-Time-Scorer"]',
    attack: 96,
    defense: 92,
    health: 98,
    image_url: "https://upload.wikimedia.org/wikipedia/commons/7/7a/LeBron_James_%2851959977144%29_%28cropped2%29.jpg",
    frame_variant: "frame_unibody_v1",
    wishlist_count: 7602,
    variants: [seededVariant("char_lebron_james", "LeBron James", "base", "Base", 1)],
  },
  {
    character_id: "char_keanu_reeves",
    name: "Keanu Reeves",
    category: "Film",
    tags: '["John-Wick","Neo","Breathtaking"]',
    attack: 89,
    defense: 87,
    health: 92,
    image_url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b4/Keanu_Reeves_at_TIFF_2025_02_%28Cropped%29.jpg/1280px-Keanu_Reeves_at_TIFF_2025_02_%28Cropped%29.jpg",
    frame_variant: "frame_unibody_v1",
    wishlist_count: 6440,
    variants: [seededVariant("char_keanu_reeves", "Keanu Reeves", "base", "Base", 1)],
  },
];

export const SEED_TEMPLATE = {
  template_id: "frame_unibody_v1",
  name: "Obsidian Unibody (B&W)",
  description:
    "Canonical 750x1050 unibody card, strict black & white: carbon-fiber body, silver frames, hex crest shield carrying the internally generated per-drop colored rarity label ([[$RARITY]] class map), monochrome artwork port with HUD corners and a lower info plaque (name, category pill, chrome variant line, unit/edition strip). Rarity is volatile — set when the card drops; any card can carry any tier.",
  target_rarity: "ALL",
  viewbox: "0 0 750 1050",
  /** Custom variable schema — card theming fuel (defaults = strict B&W). */
  variables: THEME_VARIABLES,
  svg_content: CANONICAL_SVG,
};

/** Legacy template (stat boxes on card) — dropped by migration. */
export const RETIRED_TEMPLATE_IDS = ["frame_mythic_v1"];

/** Poster-style collage frame: double photo slot, distressed caps, torn paint. */
export const SEED_TEMPLATE_SHOWCASE = {
  template_id: "frame_showcase_v1",
  name: "Crimson Showcase Montage",
  description:
    "Poster-grade collage card: aged paper sheet with burnt edges, torn crimson paint bands, a ragged duotone close-up ([[$PORTRAIT_URL]], optional — leave empty for a paint-only montage) dumping into the paint, a torn-feathered subject print ([[$IMAGE_URL]]) with clipped-print borders, a giant distressed two-line name (NAME_FIRST / NAME_LAST, caps by contract) and a chamfered ink plaque: AREA / VARIANT / EDITION / CARDCODE. Re-theme per universe via ACCENT, ACCENT_DEEP, PAPER and INK — crimson sheet by default, gold for boxters, ice-blue for hockey, you get it.",
  target_rarity: "ALL",
  viewbox: "0 0 750 1050",
  variables: SHOWCASE_VARIABLES,
  svg_content: SHOWCASE_SVG,
};

/** Every template ensured on boot. */
export const SEED_TEMPLATES = [SEED_TEMPLATE, SEED_TEMPLATE_SHOWCASE];
