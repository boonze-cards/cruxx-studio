import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/publicApi";
import { composeDropSheet, renderCardPng } from "@/lib/renderCards";
import { loadCharacters } from "@/lib/queries";
import { RARITIES, type CharacterRecord, type Rarity, type VariantRecord } from "@/lib/svgFactory";
import { ensureDb } from "@/lib/db";

export const maxDuration = 60;

/**
 * POST /api/create/drop — mint a drop sheet: {drops:[{character_id, card_type?, variant_key?}]}
 * Renders up to 3 cards side-by-side into one combined PNG (base64).
 * Auth: Authorization: Bearer cx_… + origin allow-list (portal).
 */

interface DropSpec {
  character_id?: string;
  card_type?: string;
  variant_key?: string;
}

function normalizeRarity(input: string | undefined): Rarity | null {
  const value = String(input ?? "").trim().toUpperCase();
  return (RARITIES as readonly string[]).includes(value) ? (value as Rarity) : null;
}

export async function POST(request: Request) {
  const auth = await authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: { drops?: DropSpec[] };
  try {
    body = (await request.json()) as { drops?: DropSpec[] };
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }

  const drops = Array.isArray(body.drops) ? body.drops : [];
  if (drops.length === 0) {
    return NextResponse.json(
      { error: "'drops' must be a non-empty array of {character_id, card_type?}" },
      { status: 400 }
    );
  }
  // Guard the raster pipeline on the 1GB box: cap and proceed with the first 3.
  const capped = drops.slice(0, 3);

  try {
    await ensureDb();
    const roster = await loadCharacters();
    const byId = new Map(roster.map((c) => [c.character_id, c] as const));

    type Resolved = { record: CharacterRecord; variant?: VariantRecord; rarity: Rarity };
    const resolved: Resolved[] = [];
    for (const drop of capped) {
      const card = byId.get(String(drop.character_id ?? ""));
      if (!card) {
        return NextResponse.json(
          { error: `Unknown character_id: ${drop.character_id}` },
          { status: 404 }
        );
      }
      const rarity = normalizeRarity(drop.card_type) ?? "MYTHIC";
      const key = String(drop.variant_key ?? "base");
      const variant =
        card.variants.find((v) => v.variant_key === key) ?? card.variants[0] ?? undefined;
      if (!variant) {
        return NextResponse.json(
          { error: `Character ${card.character_id} has no variants` },
          { status: 409 }
        );
      }
      resolved.push({ record: card, variant, rarity });
    }

    // Sequential — sharp memory discipline on low-RAM hosts.
    const rendered = [];
    for (const r of resolved) {
      rendered.push(await renderCardPng(r.record, r.variant as VariantRecord, r.rarity));
    }
    const sheet = await composeDropSheet(rendered);

    return NextResponse.json({
      png: sheet.png.toString("base64"),
      mime: "image/png",
      width: sheet.width,
      height: sheet.height,
      count: resolved.length,
      requested: drops.length,
      cards: resolved.map((r) => ({
        character_id: r.record.character_id,
        name: r.record.name,
        variant_key: r.variant?.variant_key ?? "base",
        card_type: r.rarity,
        card_code: r.variant?.card_code ?? "",
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Render failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
