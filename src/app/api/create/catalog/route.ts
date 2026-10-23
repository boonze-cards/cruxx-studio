import { NextResponse } from "next/server";
import { sql, ensureDb } from "@/lib/db";
import { authorizeApiRequest } from "@/lib/publicApi";
import { EDITIONS } from "@/lib/editions";

/**
 * GET /api/create/catalog — every published card, for bots to sync.
 *
 * One entry per card (character × variant). `card_id` never changes for a
 * card, so bots can key owned copies on it; `editions` lists the tiers
 * baked in its current revision. Drafts (never published, or re-opened
 * for editing) are left out, so a bot stops dropping them until the next
 * publish.
 *
 * Auth identical to /api/create/card. Not cached: it changes on publish.
 */
export async function GET(request: Request) {
  const auth = await authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  await ensureDb();
  const rows = await sql`
    SELECT k.card_id, k.character_id, c.name, k.area, k.variant,
           k.rev_id, r.variants, k.updated_at
    FROM cards k
    JOIN characters c ON c.character_id = k.character_id
    JOIN revisions r ON r.rev_id = k.rev_id
    WHERE k.status = 'published'
    ORDER BY k.character_id, k.created_at`;

  const cards = rows.map((row) => {
    const baked = (typeof row.variants === "string"
      ? JSON.parse(row.variants)
      : row.variants ?? {}) as Record<string, string>;
    return {
      card_id: row.card_id,
      character_id: row.character_id,
      name: row.name,
      area: row.area,
      variant: row.variant,
      editions: EDITIONS.filter((e) => baked[e.id]).map((e) => e.id),
      rev_id: row.rev_id,
      active: true,
      updated_at: row.updated_at.toISOString(),
    };
  });

  return NextResponse.json(
    { cards, count: cards.length },
    { headers: { "cache-control": "no-store" } }
  );
}
