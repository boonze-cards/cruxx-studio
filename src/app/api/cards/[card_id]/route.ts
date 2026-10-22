import { NextResponse } from "next/server";
import { logActivity, sql, ensureDb } from "@/lib/db";
import { deleteObject } from "@/lib/storage";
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

  const force =
    new URL(request.url).searchParams.get("force") === "1" ||
    ((await request.json().catch(() => ({}))) as { force?: boolean }).force === true;

  if (force) {
    // Hard delete a PUBLISHED card: every revision row + every baked
    // artifact + the card row. The strongest operation we have —
    // after this the character simply has one variant fewer.
    const rows = await sql`
      SELECT card_id, image, edited_image FROM cards WHERE card_id = ${card_id}`;
    if (rows.length === 0) {
      return NextResponse.json({ error: "Card not found" }, { status: 404 });
    }
    const keys = new Set<string>();
    if (rows[0].image) keys.add(rows[0].image);
    if (rows[0].edited_image) keys.add(rows[0].edited_image);
    const revRows = await sql`
      SELECT variants FROM revisions WHERE card_id = ${card_id}`;
    for (const r of revRows) {
      const variants = (typeof r.variants === "string"
        ? JSON.parse(r.variants)
        : r.variants ?? {}) as Record<string, string>;
      for (const v of Object.values(variants)) keys.add(v);
    }
    for (const key of keys) await deleteObject(key).catch(() => undefined);
    await sql`DELETE FROM publish_staging WHERE card_id = ${card_id}`;
    await sql`DELETE FROM revisions WHERE card_id = ${card_id}`;
    await sql`DELETE FROM cards WHERE card_id = ${card_id}`;
    await logActivity("card.deleted", card_id, {
      force: true, revisions_removed: revRows.length, artifacts_removed: keys.size,
    });
    return NextResponse.json({
      deleted: card_id,
      revisions_removed: revRows.length,
      artifacts_removed: keys.size,
    });
  }

  // draft delete: remove the card row (+ best-effort working image bake);
  // the raw art object stays (cheap) unless ?purge=1 — kept simple here.
  const rows = await sql`
    DELETE FROM cards WHERE card_id = ${card_id} AND status = 'draft'
    RETURNING card_id, edited_image`;
  if (rows.length === 0) {
    return NextResponse.json(
      { error: "Card not found or still published (use ?force=1 to hard delete)" },
      { status: 404 }
    );
  }
  if (rows[0].edited_image) {
    await deleteObject(rows[0].edited_image).catch(() => undefined);
  }
  await sql`DELETE FROM publish_staging WHERE card_id = ${card_id}`;
  await logActivity("card.deleted", card_id, { force: false });
  return NextResponse.json({ ok: true });
}
