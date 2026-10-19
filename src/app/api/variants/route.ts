import { NextResponse } from "next/server";
import { db, ensureDb, VARIANT_UPSERT_SQL, variantUpsertArgs } from "@/lib/db";
import { deriveCardCode } from "@/lib/svgFactory";

/**
 * Artwork-variant CRUD. `base` is protected: it can be edited but never
 * deleted, and its key can never be reassigned — every character keeps one.
 */

const RESERVED_KEYS = ["base"];

function normalizeKey(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function POST(request: Request) {
  try {
    await ensureDb();
    const body = await request.json();

    const character_id = String(body?.character_id ?? "").trim();
    const variant_key = normalizeKey(body?.variant_key);
    const variant_name = String(body?.variant_name ?? "").trim();

    const problems: string[] = [];
    if (!character_id) problems.push("character_id is required");
    if (!variant_key) problems.push("variant_key is required");
    else if (variant_key.length > 40)
      problems.push("variant_key is too long");
    if (!variant_name) problems.push("variant_name is required");

    const card_code = String(body?.card_code ?? "").trim() || null;
    const editionRaw = body?.edition;
    const edition =
      editionRaw === null || editionRaw === "" || editionRaw === undefined
        ? null
        : Math.max(0, Math.round(Number(editionRaw) || 0));

    const image_url = String(body?.image_url ?? "").trim() || null;
    const frame_variant = String(body?.frame_variant ?? "").trim() || null;

    if (problems.length > 0) {
      return NextResponse.json({ error: problems.join("; ") }, { status: 400 });
    }

    // Reject key conflicts (anything but the same row updated in place)
    if (body?.require_new_key === true && RESERVED_KEYS.includes(variant_key)) {
      return NextResponse.json(
        { error: `'base' is reserved — every character has one automatically` },
        { status: 400 }
      );
    }

    // Character must exist
    const characterExists = await db.execute({
      sql: "SELECT 1 AS ok FROM characters WHERE character_id = ?",
      args: [character_id],
    });
    if (characterExists.rows.length === 0) {
      return NextResponse.json({ error: "Unknown character_id" }, { status: 404 });
    }

    // Auto-derive card code when absent: next sequential print for the character
    let finalCardCode = card_code;
    if (!finalCardCode) {
      const characterRow = await db.execute({
        sql: "SELECT name FROM characters WHERE character_id = ?",
        args: [character_id],
      });
      const name = String(characterRow.rows[0]?.name ?? "XX");
      const [{ n }] = (
        await db.execute({
          sql: `SELECT COUNT(*) AS n FROM character_variants WHERE character_id = ?`,
          args: [character_id],
        })
      ).rows as unknown as Array<{ n: number }>;
      finalCardCode = deriveCardCode(name, Number(n) + 1);
    }

    await db.execute({
      sql: VARIANT_UPSERT_SQL,
      args: variantUpsertArgs({
        character_id,
        variant_key,
        variant_name,
        image_url,
        frame_variant,
        card_code: finalCardCode,
        edition,
      }),
    });

    return NextResponse.json({
      success: true,
      character_id,
      variant_key,
      card_code: finalCardCode,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    await ensureDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("character_id");
    const key = normalizeKey(searchParams.get("variant_key"));

    if (!id || !key) {
      return NextResponse.json(
        { error: "Missing character_id or variant_key" },
        { status: 400 }
      );
    }
    if (key === "base") {
      return NextResponse.json(
        { error: "The 'base' variant cannot be deleted" },
        { status: 400 }
      );
    }

    await db.execute({
      sql: `DELETE FROM character_variants
             WHERE character_id = ? AND variant_key = ?`,
      args: [id, key],
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
