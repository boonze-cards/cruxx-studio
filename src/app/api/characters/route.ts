import { NextResponse } from "next/server";
import { db, ensureDb, ensureCategory, CHARACTER_UPSERT_SQL, characterUpsertArgs, VARIANT_UPSERT_SQL, variantUpsertArgs } from "@/lib/db";
import { loadCharacters } from "@/lib/queries";
import { deriveCardCode } from "@/lib/svgFactory";

function tagsToJson(value: unknown): string {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "[]";
    try {
      const parsed = JSON.parse(trimmed);
      return JSON.stringify(Array.isArray(parsed) ? parsed.map(String) : [String(parsed)]);
    } catch {
      return JSON.stringify(
        trimmed.split(/[;|]/).map((t) => t.trim()).filter(Boolean)
      );
    }
  }
  if (Array.isArray(value)) {
    return JSON.stringify(value.map(String));
  }
  return "[]";
}

/** Character loading lives in `src/lib/queries.ts` (shared with Data Hub). */

export async function GET() {
  try {
    await ensureDb();
    return NextResponse.json(await loadCharacters());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await ensureDb();
    const body = await request.json();

    const character_id = String(body?.character_id ?? "").trim();
    const name = String(body?.name ?? "").trim();

    const problems: string[] = [];
    if (!character_id) problems.push("character_id is required");
    else if (!/^[a-zA-Z0-9_-]+$/.test(character_id))
      problems.push("character_id may only contain letters, digits, - and _");
    if (!name) problems.push("name is required");
    if (problems.length > 0) {
      return NextResponse.json({ error: problems.join("; ") }, { status: 400 });
    }

    const character = {
      character_id,
      name,
      category: String(body?.category ?? "General").trim() || "General",
      tags: tagsToJson(body?.tags),
      attack: Math.max(0, Math.round(Number(body?.attack) || 0)),
      defense: Math.max(0, Math.round(Number(body?.defense) || 0)),
      health: Math.max(0, Math.round(Number(body?.health) || 0)),
      image_url: String(body?.image_url ?? "").trim(),
      fg_image: String(body?.fg_image ?? "").trim() || null,
      bg_image: String(body?.bg_image ?? "").trim() || null,
      frame_variant: String(body?.frame_variant ?? "").trim(),
      artwork_variant: "",
      wishlist_count: Math.max(
        0,
        Math.round(Number(body?.wishlist_count) || 0)
      ),
    };

    await ensureCategory(character.category);

    await db.execute({
      sql: CHARACTER_UPSERT_SQL,
      args: characterUpsertArgs(character),
    });

    // Guarantee the protected 'base' variant exists for this character.
    // Its print fields follow the character defaults whenever the character
    // upsert provides them (new character) — existing variant rows are NOT
    // clobbered on edits unless explicitly provided via /api/variants.
    if (body?.initialize_base_variant === true) {
      const [{ n }] = (
        await db.execute({
          sql: `SELECT COUNT(*) AS n FROM character_variants
                 WHERE character_id = ? AND variant_key = 'base'`,
          args: [character_id],
        })
      ).rows as unknown as Array<{ n: number }>;
      if (Number(n) === 0) {
        await db.execute({
          sql: VARIANT_UPSERT_SQL,
          args: variantUpsertArgs({
            character_id,
            variant_key: "base",
            variant_name: "Base",
            image_url: character.image_url || null,
            frame_variant: character.frame_variant || null,
            card_code: deriveCardCode(name, 1),
            edition: 1,
          }),
        });
      }
    }

    return NextResponse.json({ success: true, character_id });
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
    if (!id) {
      return NextResponse.json({ error: "Missing character_id" }, { status: 400 });
    }

    await db.batch(
      [
        {
          sql: "DELETE FROM character_variants WHERE character_id = ?",
          args: [id],
        },
        { sql: "DELETE FROM characters WHERE character_id = ?", args: [id] },
      ],
      "write"
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
