import { db } from "@/lib/db";
import { sanitizeVariables, type CharacterRecord, type TemplateRecord, type VariantRecord } from "@/lib/svgFactory";

/** Characters with variants attached — used by /api/characters and Data Hub. */
export async function loadCharacters(): Promise<CharacterRecord[]> {
  const [charResult, variantResult] = await Promise.all([
    db.execute("SELECT * FROM characters ORDER BY name ASC"),
    db.execute(
      `SELECT * FROM character_variants
         ORDER BY
           CASE WHEN variant_key = 'base' THEN 0 ELSE 1 END,
           variant_name ASC`
    ),
  ]);

  const byCharacter = new Map<string, VariantRecord[]>();
  for (const row of variantResult.rows) {
    const characterId = String(row.character_id);
    const list = byCharacter.get(characterId) ?? [];
    list.push({
      character_id: characterId,
      variant_key: String(row.variant_key),
      variant_name: String(row.variant_name),
      image_url: (row.image_url as string | null) ?? null,
      frame_variant: (row.frame_variant as string | null) ?? null,
      card_code: (row.card_code as string | null) ?? null,
      edition: row.edition == null ? null : Number(row.edition),
    });
    byCharacter.set(characterId, list);
  }

  return charResult.rows.map((row) => {
    const characterId = String(row.character_id);
    return {
      character_id: characterId,
      name: String(row.name),
      category: String(row.category),
      tags: String(row.tags ?? "[]"),
      attack: Number(row.attack ?? 0),
      defense: Number(row.defense ?? 0),
      health: Number(row.health ?? 0),
      image_url: String(row.image_url ?? ""),
      fg_image: (row.fg_image as string | null) ?? null,
      bg_image: (row.bg_image as string | null) ?? null,
      frame_variant: String(row.frame_variant ?? ""),
      wishlist_count: Number(row.wishlist_count ?? 0),
      variants: (byCharacter.get(characterId) ?? []).sort((a, b) => {
        if (a.variant_key === "base") return -1;
        if (b.variant_key === "base") return 1;
        return a.variant_name.localeCompare(b.variant_name);
      }),
    } satisfies CharacterRecord;
  });
}

export async function loadTemplates(): Promise<TemplateRecord[]> {
  const result = await db.execute(
    "SELECT * FROM templates ORDER BY updated_at DESC"
  );
  return result.rows.map((row) => ({
    template_id: String(row.template_id),
    name: String(row.name),
    description: String(row.description ?? ""),
    target_rarity: String(row.target_rarity ?? "ALL"),
    viewbox: String(row.viewbox ?? "0 0 750 1050"),
    variables: sanitizeVariables(parseVariablesJson(row.variables)),
    svg_content: String(row.svg_content ?? ""),
    created_at: String(row.created_at ?? ""),
    updated_at: String(row.updated_at ?? ""),
  }));
}

/** Tolerant parse for the variables JSON column (string/object/array/null). */
function parseVariablesJson(raw: unknown): unknown {
  if (Array.isArray(raw)) return raw;
  if (raw == null) return [];
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export interface CategoryRecord {
  name: string;
  color: string;
  description: string;
  usage_count: number;
}

export async function loadCategories(): Promise<CategoryRecord[]> {
  const result = await db.execute(
    `SELECT c.name, c.color, c.description,
            (SELECT COUNT(*) FROM characters ch WHERE ch.category = c.name) AS usage_count
       FROM categories c
      ORDER BY c.name ASC`
  );
  return result.rows.map((row) => ({
    name: String(row.name),
    color: String(row.color),
    description: String(row.description ?? ""),
    usage_count: Number(row.usage_count ?? 0),
  }));
}
