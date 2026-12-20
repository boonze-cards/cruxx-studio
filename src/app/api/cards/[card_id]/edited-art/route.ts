import { NextResponse } from "next/server";
import { logActivity, sql, ensureDb } from "@/lib/db";
import { putObject, deleteObject } from "@/lib/storage";
import { sha256HexBytes } from "@/lib/hash";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

/**
 * POST /api/cards/<card_id>/edited-art — persist the designer's edited
 * working image (Studio sends the editor's output PNG after every save).
 * Stored as art/<card_id>.edited.png; the bake pipeline uses this instead
 * of the raw artwork when present.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ card_id: string }> }
) {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if ((await verifySessionToken(match?.[1] ?? null)) === null) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { card_id } = await params;

  await ensureDb();
  const exists = await sql`SELECT card_id FROM cards WHERE card_id = ${card_id}`;
  if (exists.length === 0) {
    return NextResponse.json({ error: "Card not found" }, { status: 404 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Multipart form required" }, { status: 400 });
  }
  const file = form.get("image");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing image file" }, { status: 400 });
  }

  // Large edits arrive as WebP or JPEG; the key keeps its historical name.
  const mime = ["image/webp", "image/jpeg"].includes(file.type) ? file.type : "image/png";
  const bytes = new Uint8Array(await file.arrayBuffer());
  const editHash = sha256HexBytes(bytes);
  const key = `art/${card_id}.edited.png`;

  await putObject(key, bytes, mime);
  await sql`
    UPDATE cards SET edited_image = ${key}, edit_hash = ${editHash}, updated_at = now()
    WHERE card_id = ${card_id}`;

  await logActivity("working.saved", card_id, { edited_image: key, edit_hash: editHash });
  return NextResponse.json({ edited_image: key, edit_hash: editHash }, { status: 201 });
}

/** DELETE — clear the working image: back to raw artwork as the bake base. */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ card_id: string }> }
) {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if ((await verifySessionToken(match?.[1] ?? null)) === null) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { card_id } = await params;

  await ensureDb();
  const rows = await sql`
    UPDATE cards SET edited_image = NULL, edit_hash = NULL, updated_at = now()
    WHERE card_id = ${card_id}
    RETURNING edited_image`;
  if (rows.length === 0) {
    return NextResponse.json({ error: "Card not found" }, { status: 404 });
  }
  if (rows[0].edited_image) {
    await deleteObject(rows[0].edited_image).catch(() => undefined);
  }
  await logActivity("working.cleared", card_id, {});
  return NextResponse.json({ cleared: true });
}
