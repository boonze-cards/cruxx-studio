import { NextResponse } from "next/server";
import { sql, ensureDb } from "@/lib/db";
import { EDITIONS } from "@/lib/editions";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

// Includes sending the card to the renderer.
export const maxDuration = 60;

async function requireAdmin(request: Request): Promise<boolean> {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  return (await verifySessionToken(match?.[1] ?? null)) !== null;
}

/**
 * POST /api/cards/<id>/publish/finalize — complete a staged publish.
 * Body: { publish_id, image_hash, force? }
 *
 * Collects every staged tier artifact, hands it to the shared finalize
 * logic (fingerprint → write-once artifacts → revision row → promotion)
 * and clears the staging rows.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ card_id: string }> }
) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { card_id } = await params;

  let body: { publish_id?: string; image_hash?: string; force?: boolean; edit_hash?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }
  if (!body.publish_id) {
    return NextResponse.json({ error: "Missing publish_id" }, { status: 400 });
  }

  await ensureDb();
  const cardRows = await sql`
    SELECT card_id, character_id, area, variant, edition, image, image_hash
    FROM cards WHERE card_id = ${card_id}`;
  if (cardRows.length === 0) {
    return NextResponse.json({ error: "Card not found" }, { status: 404 });
  }
  if (!cardRows[0].image) {
    return NextResponse.json({ error: "Card has no artwork" }, { status: 409 });
  }

  const staged = await sql`
    SELECT tier, data, content_hash
    FROM publish_staging
    WHERE publish_id = ${body.publish_id} AND card_id = ${card_id}
    ORDER BY tier`;
  if (staged.length === 0) {
    return NextResponse.json({ error: "Nothing staged" }, { status: 400 });
  }
  const stagedTiers = new Set(staged.map((row) => row.tier));
  const missing = EDITIONS.filter((e) => !stagedTiers.has(e.id)).map((e) => e.id);

  // defer import to avoid a cycle (publish route imports this module's deps)
  const { finalizeRevision } = await import(
    "@/app/api/cards/[card_id]/publish/route"
  );

  const engine = request.headers.get("user-agent") ?? "unknown";
  const result = await finalizeRevision({
    engine,
    imageHash: body.image_hash ?? cardRows[0].image_hash ?? "",
    card: {
      card_id: cardRows[0].card_id,
      character_id: cardRows[0].character_id,
      area: cardRows[0].area,
      variant: cardRows[0].variant,
      edition: cardRows[0].edition,
      image: cardRows[0].image,
    },
    tierContents: staged.map((row) => ({
      tier: row.tier,
      bytes: row.data as unknown as Uint8Array,
      hash: row.content_hash,
    })),
    editHash: body.edit_hash,
    force: body.force === true,
  });

  await sql`
    DELETE FROM publish_staging
    WHERE publish_id = ${body.publish_id} AND card_id = ${card_id}`;

  return result;
}
