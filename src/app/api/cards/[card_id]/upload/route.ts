import { NextResponse } from "next/server";
import { logActivity, sql, ensureDb, cardKey } from "@/lib/db";
import { putObject } from "@/lib/storage";
import { sha256HexBytes } from "@/lib/hash";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

async function requireAdmin(request: Request): Promise<boolean> {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  return (await verifySessionToken(match?.[1] ?? null)) !== null;
}

/** Upload a card's full-bleed artwork (multipart form, field "image"). */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ card_id: string }> }
) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { card_id } = await params;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form" }, { status: 400 });
  }
  const file = form.get("image");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Missing image file" }, { status: 400 });
  }
  if (file.size > 12 * 1024 * 1024) {
    return NextResponse.json({ error: "Image too large (≤ 12MB)" }, { status: 413 });
  }

  const mime = file.type || "image/png";
  if (!mime.startsWith("image/")) {
    return NextResponse.json({ error: "Not an image" }, { status: 415 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const hash = await sha256HexBytes(bytes);
  const key = cardKey(card_id, Date.now(), mime.split("/")[1] ?? "png");

  await ensureDb();
  await putObject(key, bytes, mime);
  const rows = await sql`
    UPDATE cards
    SET image = ${key}, image_hash = ${hash},
        edited_image = NULL, edit_hash = NULL, updated_at = now()
    WHERE card_id = ${card_id} AND status = 'draft'
    RETURNING card_id`;
  if (rows.length === 0) {
    return NextResponse.json(
      { error: "Card not found or published (reopen before replacing artwork)" },
      { status: 409 }
    );
  }

  await logActivity("art.uploaded", card_id, { image: key, image_hash: hash });
  return NextResponse.json({ image: key, image_hash: hash });
}
