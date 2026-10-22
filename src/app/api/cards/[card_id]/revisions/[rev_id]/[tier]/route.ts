import { NextResponse } from "next/server";
import { sql, ensureDb } from "@/lib/db";
import { getObject } from "@/lib/storage";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

/**
 * GET /api/cards/<card_id>/revisions/<rev_id>/<tier>.png — serve one baked
 * artifact from history (admin-gated; bots use /api/create/*).
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ card_id: string; rev_id: string; tier: string }> }
) {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if ((await verifySessionToken(match?.[1] ?? null)) === null) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { card_id, rev_id, tier } = await params;

  await ensureDb();
  const rows = await sql`
    SELECT variants FROM revisions
    WHERE rev_id = ${rev_id} AND card_id = ${card_id}`;

  const rawVariants = rows[0]?.variants;
  if (!rawVariants) {
    return NextResponse.json({ error: "Revision not found" }, { status: 404 });
  }
  const variants = (typeof rawVariants === "string" ? JSON.parse(rawVariants) : rawVariants) as Record<string, string>;
  const key = variants[tier];
  if (!key) {
    return NextResponse.json(
      { error: `Tier not baked: ${tier}`, available: Object.keys(variants) },
      { status: 404 }
    );
  }
  const obj = await getObject(key);
  if (!obj) {
    return NextResponse.json({ error: "Artifact missing from store" }, { status: 410 });
  }
  return new Response(obj.bytes, {
    status: 200,
    headers: {
      "content-type": "image/png",
      "cache-control": "no-store",
    },
  });
}
