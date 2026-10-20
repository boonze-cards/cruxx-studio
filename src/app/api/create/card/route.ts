import { NextResponse } from "next/server";
import { authorizeApiRequest } from "@/lib/publicApi";
import { renderCardPng } from "@/lib/renderCards";
import { loadCharacters } from "@/lib/queries";
import {
  DEFAULT_PRINT_RARITY,
  RARITIES,
  deriveCardCode,
  type CharacterRecord,
  type Rarity,
  type VariantRecord,
} from "@/lib/svgFactory";
import { ensureDb } from "@/lib/db";

export const maxDuration = 60;

/**
 * POST /api/create/card — render one PNG card.
 *
 * Two modes_share:
 *   A) reference:    {character_id, card_type?, variant_key?}
 *   B) schema:       full card JSON (name, category, variant_name, edition,
 *                    card_code?, fg_image, bg_image, image_url?, tags?,
 *                    theme?: {ACCENT, ACCENT_2, BG_TONE, PAPER, INK, CODE, …})
 * Auth: Authorization: Bearer cx_… + origin allow-list (portal).
 */

interface CardPayload {
  // reference mode
  character_id?: string;
  variant_key?: string;
  // schema mode
  name?: string;
  category?: string;
  tags?: string[] | string;
  variant_name?: string;
  edition?: number | string;
  card_code?: string;
  fg_image?: string;
  bg_image?: string;
  image_url?: string;
  // shared
  card_type?: string;
  theme?: Record<string, string>;
}

function normalizeRarity(input: string | undefined): Rarity | null {
  const value = String(input ?? "").trim().toUpperCase();
  return (RARITIES as readonly string[]).includes(value) ? (value as Rarity) : null;
}

function toTagsField(tags: CardPayload["tags"]): string {
  if (Array.isArray(tags)) return JSON.stringify(tags.map(String).slice(0, 12));
  if (typeof tags === "string") return JSON.stringify([tags]);
  return "[]";
}

export async function POST(request: Request) {
  const auth = await authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: CardPayload;
  try {
    body = (await request.json()) as CardPayload;
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }

  const rarity = normalizeRarity(body.card_type) ?? DEFAULT_PRINT_RARITY;

  try {
    await ensureDb();
    let character: CharacterRecord | null = null;
    let variant: VariantRecord | null = null;

    if (body.character_id) {
      const roster = await loadCharacters();
      character = roster.find((c) => c.character_id === body.character_id) ?? null;
      if (!character) {
        return NextResponse.json(
          { error: `Unknown character_id: ${body.character_id}` },
          { status: 404 }
        );
      }
      const key = String(body.variant_key ?? "base");
      variant = character.variants.find((v) => v.variant_key === key) ?? character.variants[0] ?? null;
      if (!variant) {
        return NextResponse.json(
          { error: `Character ${character.character_id} has no variants` },
          { status: 409 }
        );
      }
    } else {
      // Schema mode — ephemeral record, nothing persisted.
      const name = String(body.name ?? "").trim();
      if (!name) {
        return NextResponse.json(
          { error: "Missing both character_id (reference mode) and name (schema mode)" },
          { status: 400 }
        );
      }
      const edition = Math.max(1, Math.round(Number(body.edition) || 1));
      character = {
        character_id: `adhoc_${deriveCardCode(name, 1)}`,
        name,
        category: String(body.category ?? "General").trim() || "General",
        tags: toTagsField(body.tags),
        attack: 0,
        defense: 0,
        health: 0,
        wishlist_count: 0,
        image_url: String(body.image_url ?? "").trim(),
        fg_image: String(body.fg_image ?? "").trim() || null,
        bg_image: String(body.bg_image ?? "").trim() || null,
        frame_variant: "",
        variants: [],
      };
      variant = {
        character_id: character.character_id,
        variant_key: "base",
        variant_name: String(body.variant_name ?? "Base").trim() || "Base",
        image_url: null,
        frame_variant: null,
        card_code: String(body.card_code ?? "").trim() || deriveCardCode(name, edition),
        edition,
      };
    }

    const rendered = await renderCardPng(character, variant, rarity, body.theme ?? {});
    const { resolveCard } = await import("@/lib/svgFactory");
    const card = resolveCard(character, variant, rarity);

    return NextResponse.json({
      png: rendered.png.toString("base64"),
      mime: "image/png",
      width: rendered.width,
      height: rendered.height,
      card_code: card.card_code,
      card_type: rarity,
      edition: card.edition,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Render failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
