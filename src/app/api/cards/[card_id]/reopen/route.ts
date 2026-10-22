import { NextResponse } from "next/server";
import { logActivity, sql, ensureDb } from "@/lib/db";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

async function requireAdmin(request: Request): Promise<boolean> {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  return (await verifySessionToken(match?.[1] ?? null)) !== null;
}

/**
 * POST /api/cards/<id>/reopen — open a published card for editing.
 *
 * The card drops back to draft; its published artifacts and revision stay
 * alive and are still served to bots until an overwrite publish (force)
 * deletes them and bakes the replacement. Re-publishing without force
 * creates a normal revision (history preserved).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ card_id: string }> }
) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { card_id } = await params;

  await ensureDb();
  const rows = await sql`
    UPDATE cards SET status = 'draft', updated_at = now()
    WHERE card_id = ${card_id} AND status = 'published'
    RETURNING card_id`;

  if (rows.length === 0) {
    return NextResponse.json(
      { error: "Card not found or already a draft" },
      { status: 409 }
    );
  }
  await logActivity("card.reopened", card_id, {});
  return NextResponse.json({ ok: true, status: "draft" });
}
