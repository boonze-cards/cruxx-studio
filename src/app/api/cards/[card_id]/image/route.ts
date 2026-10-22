import { NextResponse } from "next/server";
import { sql, ensureDb } from "@/lib/db";
import { getObject } from "@/lib/storage";

/**
 * Serve a card's raw full-bleed artwork (designer upload) through our origin
 * so the portal's canvas bake stays same-origin (no tainted canvas).
 * Immutable once uploaded.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ card_id: string }> }
) {
  const { card_id } = await params;
  const wantEdited = new URL(request.url).searchParams.get("edited") === "1";
  await ensureDb();
  const rows = await sql`
    SELECT image, edited_image FROM cards WHERE card_id = ${card_id}`;
  const key = wantEdited
    ? (rows[0]?.edited_image as string | undefined)
    : (rows[0]?.image as string | undefined);
  if (!key) {
    return NextResponse.json({ error: "Card has no image yet" }, { status: 404 });
  }
  const obj = await getObject(key);
  if (!obj) {
    return NextResponse.json({ error: "Artwork missing from store" }, { status: 410 });
  }
  return new Response(obj.bytes, {
    status: 200,
    headers: {
      "content-type": obj.mime,
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}
