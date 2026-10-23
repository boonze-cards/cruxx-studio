import { NextResponse } from "next/server";
import { ensureDb } from "@/lib/db";
import { authorizeApiRequest } from "@/lib/publicApi";
import { getObject } from "@/lib/storage";
import { resolveEdition } from "@/lib/editions";
import { findServedCard } from "@/lib/artifacts";

/**
 * GET/POST /api/create/card — serve ONE baked card artifact.
 *
 *   ?character=dua-lipa            → character's latest published card
 *   &variant=Neon                  → specific variant card (default: latest)
 *   &edition=Rare                  → tier of that revision (default Common)
 *   &rev=r_…                       → that published revision, if still stored
 *                                    (falls back to the latest otherwise)
 *   &format=base64                 → JSON {image_base64,…} instead of raw PNG
 *
 * Auth: Bearer cx_… + portal origin allow-list. Artifacts are immutable, so
 * a response for a pinned ?rev= is cached forever. Without one the URL means
 * "latest", which changes on republish, so it's cached briefly.
 */

function cacheControl(pinned: boolean): string {
  return pinned ? "public, max-age=31536000, immutable" : "public, max-age=300";
}

function pngResponse(bytes: ArrayBuffer, revId: string, pinned: boolean): Response {
  return new Response(bytes, {
    status: 200,
    headers: {
      "content-type": "image/png",
      "cache-control": cacheControl(pinned),
      "x-cruxx-rev-id": revId,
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
  const rev = url.searchParams.get("rev")?.trim() || null;
  const wantBase64 = url.searchParams.get("format") === "base64";

  if (!character) {
    return NextResponse.json(
      { error: "Missing ?character=<character_id>" },
      { status: 400 }
    );
  }

  await ensureDb();
  const card = await findServedCard(character, variantParam || null, rev);
  if (!card) {
    return NextResponse.json(
      { error: `No published card for character: ${character}` },
      { status: 404 }
    );
  }

  const pinned = rev !== null && rev === card.rev_id;
  const variants = card.variants;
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
      { headers: { "cache-control": cacheControl(pinned), "x-cruxx-rev-id": card.rev_id } }
    );
  }
  return pngResponse(obj.bytes, card.rev_id, pinned);
}
