import { NextResponse } from "next/server";
import { sql, ensureDb } from "@/lib/db";
import { authorizeApiRequest } from "@/lib/publicApi";
import { getObject } from "@/lib/storage";
import { resolveEdition } from "@/lib/editions";

/**
 * GET/POST /api/create/card — serve ONE baked card artifact.
 *
 *   ?character=dua-lipa            → character's latest published card
 *   &variant=Neon                  → specific variant card (default: latest)
 *   &edition=Rare                  → tier of that revision (default Common)
 *   &format=base64                 → JSON {image_base64,…} instead of raw PNG
 *
 * Auth: Bearer cx_… + portal origin allow-list. Artifacts are immutable, so
 * response caching is generous — edge caches make this a CDN-class route.
 */

async function latestPublishedCard(characterId: string, variant: string | null) {
  const rows = variant
    ? await sql`
        SELECT card_id, character_id, area, variant, edition, rev_id
        FROM cards
        WHERE character_id = ${characterId} AND variant = ${variant}
          AND status = 'published' AND rev_id IS NOT NULL
        ORDER BY updated_at DESC
        LIMIT 1`
    : await sql`
        SELECT card_id, character_id, area, variant, edition, rev_id
        FROM cards
        WHERE character_id = ${characterId} AND status = 'published' AND rev_id IS NOT NULL
        ORDER BY updated_at DESC
        LIMIT 1`;
  return rows[0] ?? null;
}

function immutablePng(bytes: ArrayBuffer): Response {
  return new Response(bytes, {
    status: 200,
    headers: {
      "content-type": "image/png",
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}

export async function GET(request: Request) {
  const auth = await authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  return handle(request);
}

export async function POST(request: Request) {
  const auth = await authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  return handle(request);
}

async function handle(request: Request) {
  const url = new URL(request.url);
  const character = url.searchParams.get("character")?.trim() ?? "";
  const variantParam = url.searchParams.get("variant")?.trim() ?? "";
  const edition = resolveEdition(url.searchParams.get("edition"));
  const wantBase64 = url.searchParams.get("format") === "base64";

  if (!character) {
    return NextResponse.json(
      { error: "Missing ?character=<character_id>" },
      { status: 400 }
    );
  }

  await ensureDb();
  const card = await latestPublishedCard(character, variantParam || null);
  if (!card) {
    return NextResponse.json(
      { error: `No published card for character: ${character}` },
      { status: 404 }
    );
  }

  const revRows = await sql`
    SELECT variants FROM revisions WHERE rev_id = ${card.rev_id}`;
  if (revRows.length === 0) {
    return NextResponse.json({ error: "Revision missing" }, { status: 410 });
  }
  const rawVariants = revRows[0].variants;
  const variants = (typeof rawVariants === "string" ? JSON.parse(rawVariants) : rawVariants) as Record<string, string>;
  const key = variants[edition.id];
  if (!key) {
    return NextResponse.json(
      {
        error: `Edition not baked: ${edition.id}`,
        available: Object.keys(variants),
      },
      { status: 404 }
    );
  }

  const obj = await getObject(key);
  if (!obj) {
    return NextResponse.json({ error: "Artifact missing from store" }, { status: 410 });
  }

  if (wantBase64) {
    return NextResponse.json(
      {
        character_id: card.character_id,
        card_id: card.card_id,
        rev_id: card.rev_id,
        area: card.area,
        variant: card.variant,
        edition: edition.id,
        mime: "image/png",
        image_base64: Buffer.from(obj.bytes).toString("base64"),
      },
      { headers: { "cache-control": "public, max-age=31536000, immutable" } }
    );
  }
  return immutablePng(obj.bytes);
}
