import { NextResponse } from "next/server";
import { sql, ensureDb } from "@/lib/db";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { AREA_OPTIONS } from "@/lib/areas";
import { EDITIONS } from "@/lib/editions";

async function requireAdmin(request: Request): Promise<boolean> {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  return (await verifySessionToken(match?.[1] ?? null)) !== null;
}

/** Edit a draft card's fields. Published cards are immutable — edits create
 * new revisions (drafts may only exist when a card is re-opened for edit). */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ card_id: string }> }
) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { card_id } = await params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  const area = typeof body.area === "string" ? body.area.trim() : null;
  const variant = typeof body.variant === "string" ? body.variant.trim() : null;
  const edition = typeof body.edition === "string" ? body.edition.trim() : null;
  const edit =
    body.edit !== null && typeof body.edit === "object" ? body.edit : null;

  if (area && !AREA_OPTIONS.includes(area)) {
    return NextResponse.json({ error: `Unknown area: ${area}` }, { status: 400 });
  }
  if (edition && !EDITIONS.some((e) => e.id === edition)) {
    return NextResponse.json({ error: `Unknown edition: ${edition}` }, { status: 400 });
  }

  await ensureDb();
  const rows = await sql`
    UPDATE cards SET
      area        = COALESCE(${area}, area),
      variant     = COALESCE(${variant}, variant),
      edition     = COALESCE(${edition}, edition),
      edit        = COALESCE(${edit !== null ? sql.json(edit as unknown as Parameters<typeof sql.json>[0]) : sql`NULL`}, edit),
      updated_at  = now()
    WHERE card_id = ${card_id} AND status = 'draft'
    RETURNING card_id, area, variant, edition, status, edit`;

  if (rows.length === 0) {
    return NextResponse.json(
      { error: "Card not found or published (published cards are immutable)" },
      { status: 409 }
    );
  }
  const k = rows[0];
  return NextResponse.json({
    card_id: k.card_id,
    area: k.area,
    variant: k.variant,
    edition: k.edition,
    status: k.status,
    edit: k.edit,
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ card_id: string }> }
) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { card_id } = await params;
  await ensureDb();
  const rows = await sql`
    DELETE FROM cards WHERE card_id = ${card_id} AND status = 'draft'
    RETURNING card_id`;
  if (rows.length === 0) {
    return NextResponse.json(
      { error: "Card not found or still published" },
      { status: 404 }
    );
  }
  return NextResponse.json({ ok: true });
}
