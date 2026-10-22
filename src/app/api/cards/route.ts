import { NextResponse } from "next/server";
import { logActivity, sql, ensureDb } from "@/lib/db";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { AREA_OPTIONS } from "@/lib/areas";

/** slugify a variant label into the card-id suffix ("" for "Base"). */
function variantSlug(variant: string): string {
  const slug = variant
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug === "base" ? "" : `_${slug}`;
}

/**
 * POST /api/cards — open a NEW draft card (variant) for a character.
 * Body: { character_id, variant?, area? }
 *
 * Every character can hold multiple variant cards ("Base", "Neon", …);
 * each card publishes its own revision chain, and the bot surface can
 * address a specific one via /api/create/card?variant=….
 */
export async function POST(request: Request) {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if ((await verifySessionToken(match?.[1] ?? null)) === null) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const characterId = typeof body.character_id === "string" ? body.character_id.trim() : "";
  const variant = typeof body.variant === "string" && body.variant.trim() ? body.variant.trim() : "Base";
  const area = typeof body.area === "string" && AREA_OPTIONS.includes(body.area) ? body.area : null;

  if (!characterId) {
    return NextResponse.json({ error: "Missing character_id" }, { status: 400 });
  }

  await ensureDb();
  const charRows = await sql`
    SELECT character_id, area FROM characters WHERE character_id = ${characterId}`;
  if (charRows.length === 0) {
    return NextResponse.json({ error: `Unknown character: ${characterId}` }, { status: 404 });
  }
  const charArea = area ?? charRows[0].area;

  const cardId = `c_${characterId}${variantSlug(variant)}`;
  const existing = await sql`
    SELECT card_id FROM cards WHERE card_id = ${cardId}`;
  if (existing.length > 0) {
    return NextResponse.json(
      { error: `Variant "${variant}" already exists for this character` },
      { status: 409 }
    );
  }

  const rows = await sql`
    INSERT INTO cards (card_id, character_id, area, variant, edition)
    VALUES (${cardId}, ${characterId}, ${charArea}, ${variant}, 'Common')
    RETURNING card_id, character_id, area, variant, edition, status`;

  const k = rows[0];
  await logActivity("variant.opened", k.card_id, {
    character_id: k.character_id, variant: k.variant, area: k.area,
  });
  return NextResponse.json(
    {
      card_id: k.card_id,
      character_id: k.character_id,
      area: k.area,
      variant: k.variant,
      edition: k.edition,
      status: k.status,
    },
    { status: 201 }
  );
}
