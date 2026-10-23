import { sql } from "@/lib/db";

/**
 * Lookups shared by the public card/drop/catalog routes: which published
 * revision serves a character (+ variant, + pinned rev), and its baked
 * tier keys.
 */

export interface ServedCard {
  card_id: string;
  character_id: string;
  area: string;
  variant: string;
  rev_id: string;
  /** tier id ("Common", …) → object key */
  variants: Record<string, string>;
}

export function parseVariants(raw: unknown): Record<string, string> {
  const value = typeof raw === "string" ? JSON.parse(raw) : raw;
  return (value ?? {}) as Record<string, string>;
}

/**
 * The revision to serve for `characterId`:
 *  - `rev` given and still stored for that character (and variant) → that
 *    exact revision, so a bot copy keeps the art it was minted with;
 *  - otherwise the latest published card (of `variant`, if given).
 * A force-overwrite or hard delete removes old revisions, so a pinned rev
 * falls back to the latest one rather than failing.
 */
export async function findServedCard(
  characterId: string,
  variant: string | null,
  rev: string | null
): Promise<ServedCard | null> {
  if (rev) {
    const pinned = await sql`
      SELECT k.card_id, k.character_id, k.area, k.variant, r.rev_id, r.variants
      FROM revisions r JOIN cards k ON k.card_id = r.card_id
      WHERE r.rev_id = ${rev} AND k.character_id = ${characterId}
        AND (${variant}::text IS NULL OR k.variant = ${variant})
      LIMIT 1`;
    if (pinned[0]) return toServed(pinned[0]);
  }
  const latest = await sql`
    SELECT k.card_id, k.character_id, k.area, k.variant, r.rev_id, r.variants
    FROM cards k JOIN revisions r ON r.rev_id = k.rev_id
    WHERE k.character_id = ${characterId}
      AND (${variant}::text IS NULL OR k.variant = ${variant})
      AND k.status = 'published'
    ORDER BY k.updated_at DESC
    LIMIT 1`;
  return latest[0] ? toServed(latest[0]) : null;
}

function toServed(row: Record<string, unknown>): ServedCard {
  return {
    card_id: String(row.card_id),
    character_id: String(row.character_id),
    area: String(row.area),
    variant: String(row.variant),
    rev_id: String(row.rev_id),
    variants: parseVariants(row.variants),
  };
}
