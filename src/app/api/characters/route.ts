import { NextResponse } from "next/server";
import { logActivity, sql, ensureDb } from "@/lib/db";
import { rendererStatus } from "@/lib/renderer";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

/** Roster — characters with their minimal v1 cards. */

async function requireAdmin(request: Request): Promise<boolean> {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  return (await verifySessionToken(match?.[1] ?? null)) !== null;
}

export async function GET(request: Request) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  await ensureDb();
  const characters = await sql`
    SELECT character_id, name, area, created_at
    FROM characters ORDER BY name`;

  const cards = await sql`
    SELECT card_id, character_id, area, variant, edition,
           image, status, rev_id, image_hash, edited_image, edit_hash,
           renderer_rev, renderer_error,
           created_at, updated_at
    FROM cards ORDER BY character_id, created_at`;

  const chars = characters.map((c) => ({
    character_id: c.character_id,
    name: c.name,
    area: c.area,
    created_at: c.created_at.toISOString(),
    cards: cards
      .filter((k) => k.character_id === c.character_id)
      .map((k) => ({
        card_id: k.card_id,
        character_id: k.character_id,
        area: k.area,
        variant: k.variant,
        edition: k.edition,
        image: k.image,
        status: k.status,
        rev_id: k.rev_id,
        image_hash: k.image_hash,
        edited_image: k.edited_image,
        edit_hash: k.edit_hash,
        renderer: rendererStatus(k),
        created_at: k.created_at.toISOString(),
        updated_at: k.updated_at.toISOString(),
      })),
  }));

  return NextResponse.json({ characters: chars });
}

export async function POST(request: Request) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as {
    name?: string;
    area?: string;
  };
  const name = String(body.name ?? "").trim();
  if (!name) {
    return NextResponse.json({ error: "Missing name" }, { status: 400 });
  }
  const area = String(body.area ?? "General").trim() || "General";
  const characterId =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || `c_${Date.now().toString(36)}`;

  await ensureDb();
  try {
    await sql`
      INSERT INTO characters (character_id, name, area)
      VALUES (${characterId}, ${name}, ${area})`;
  } catch {
    return NextResponse.json(
      { error: "Character id already exists" },
      { status: 409 }
    );
  }

  await sql`
    INSERT INTO cards (card_id, character_id, area, variant, edition)
    VALUES (${"c_" + characterId}, ${characterId}, ${area}, 'Base', 'Common')
    ON CONFLICT (card_id) DO NOTHING`;

  await logActivity("character.created", characterId, { name, area });
  return NextResponse.json({ character_id: characterId }, { status: 201 });
}
