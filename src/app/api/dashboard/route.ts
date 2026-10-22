import { NextResponse } from "next/server";
import { sql, ensureDb } from "@/lib/db";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

/**
 * GET /api/dashboard — the dashboard payload: ledger totals, the most
 * recently touched cards, and the last activity events.
 */
export async function GET(request: Request) {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if ((await verifySessionToken(match?.[1] ?? null)) === null) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await ensureDb();

  const [totalsRows, cards, events] = await Promise.all([
    sql`
      SELECT
        (SELECT count(*)::int FROM characters) AS characters,
        (SELECT count(*)::int FROM cards) AS cards,
        (SELECT count(*)::int FROM cards WHERE status = 'published') AS published,
        (SELECT count(*)::int FROM cards WHERE status = 'draft' AND image IS NOT NULL) AS ready_to_publish,
        (SELECT count(*)::int FROM revisions) AS revisions`,
    sql`
      SELECT k.card_id, k.character_id, k.area, k.variant, k.edition, k.image,
             k.status, k.rev_id, k.edited_image IS NOT NULL AND k.edit_hash IS NOT NULL AS has_working,
             k.updated_at, c.name AS character_name
      FROM cards k
      JOIN characters c ON c.character_id = k.character_id
      ORDER BY k.updated_at DESC
      LIMIT 12`,
    sql`
      SELECT id, at, action, target, detail
      FROM activity ORDER BY at DESC LIMIT 40`,
  ]);

  return NextResponse.json({
    totals: totalsRows[0],
    cards: cards.map((k) => ({
      card_id: k.card_id,
      character_id: k.character_id,
      character_name: k.character_name,
      area: k.area,
      variant: k.variant,
      edition: k.edition,
      image: k.image,
      status: k.status,
      rev_id: k.rev_id,
      has_working: k.has_working,
      updated_at: k.updated_at.toISOString(),
    })),
    activity: events.map((e) => ({
      id: String(e.id),
      at: (e.at instanceof Date ? e.at : new Date(e.at)).toISOString(),
      action: e.action,
      target: e.target,
      detail: typeof e.detail === "string" ? JSON.parse(e.detail) : e.detail ?? {},
    })),
  });
}
