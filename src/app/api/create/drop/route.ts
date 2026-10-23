import { NextResponse } from "next/server";
import { sql, ensureDb } from "@/lib/db";
import { authorizeApiRequest } from "@/lib/publicApi";
import { getObject } from "@/lib/storage";
import { resolveEdition } from "@/lib/editions";
import { findServedCard } from "@/lib/artifacts";

/**
 * GET /api/create/drop — up to three baked cards in ONE combined image
 * (horizontal drop, 24px gutters, alternating vertical stagger).
 *
 *   ?characters=a,b,c          (default: three most-recently published characters)
 *   &variants=Base,Neon,Base   per-slot variant (default: latest card of each)
 *   &editions=Epic,Common,Rare per-slot tier (default: &edition)
 *   &edition=Common            tier for slots without their own (default Common)
 *   &strict=1                  404 if any slot can't be drawn, instead of
 *                              silently leaving it out
 *   &format=webp               WebP instead of PNG (much smaller)
 *
 * The response carries `x-cruxx-card-count` (cards drawn) and
 * `x-cruxx-rev-ids` (their revisions, in order).
 * Auth + caching identical to /api/create/card.
 */

interface Slot {
  character_id: string;
  variant: string | null;
  edition: string | null;
}

function list(param: string | null): string[] {
  return (param ?? "").split(",").map((s) => s.trim());
}

export async function GET(request: Request) {
  const auth = await authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const url = new URL(request.url);
  const defaultEdition = url.searchParams.get("edition");
  const strict = url.searchParams.get("strict") === "1";
  const webp = url.searchParams.get("format") === "webp";
  const variants = list(url.searchParams.get("variants"));
  const editions = list(url.searchParams.get("editions"));
  const requested: Slot[] = list(url.searchParams.get("characters"))
    .map((character_id, i) => ({
      character_id,
      variant: variants[i] || null,
      edition: editions[i] || defaultEdition,
    }))
    .filter((slot) => slot.character_id)
    .slice(0, 3);

  await ensureDb();

  const slots: Slot[] =
    requested.length > 0
      ? requested
      : (
          await sql`
            SELECT DISTINCT ON (character_id) character_id
            FROM cards
            WHERE status = 'published' AND rev_id IS NOT NULL
            ORDER BY character_id, updated_at DESC
            LIMIT 3`
        ).map((row) => ({
          character_id: String(row.character_id),
          variant: null,
          edition: defaultEdition,
        }));

  if (slots.length === 0) {
    return NextResponse.json({ error: "No published cards" }, { status: 404 });
  }

  const images: Buffer[] = [];
  const revIds: string[] = [];
  for (const [index, slot] of slots.entries()) {
    const edition = resolveEdition(slot.edition);
    const card = await findServedCard(slot.character_id, slot.variant, null);
    const key = card?.variants[edition.id];
    const obj = key ? await getObject(key) : null;
    if (!card || !obj) {
      if (!strict) continue;
      const label = [slot.character_id, slot.variant, edition.id].filter(Boolean).join(" · ");
      return NextResponse.json(
        {
          error: !card
            ? `No published card: ${label}`
            : !key
              ? `Edition not baked: ${label}`
              : `Artifact missing from store: ${label}`,
          slot: index + 1,
        },
        { status: card && key ? 410 : 404 }
      );
    }
    images.push(Buffer.from(obj.bytes));
    revIds.push(card.rev_id);
  }

  if (images.length === 0) {
    return NextResponse.json(
      { error: "None of the requested cards could be drawn" },
      { status: 404 }
    );
  }

  const { default: sharp } = await import("sharp");
  const STAGGER = 24;
  const GAP = 24;
  const CARD_W = 750;
  const CARD_H = 1050;
  const sheetW = images.length * CARD_W + (images.length - 1) * GAP;
  const sheetH = CARD_H + STAGGER * 3; // stagger headroom top + bottom
  const composites = images.map((input, i) => ({
    input,
    left: i * (CARD_W + GAP),
    top: STAGGER + (i % 2 === 1 ? STAGGER : 0),
  }));

  const sheet = sharp({
    create: {
      width: sheetW,
      height: sheetH,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  }).composite(composites);
  const image = webp
    ? await sheet.webp({ quality: 90 }).toBuffer()
    : await sheet.png().toBuffer();

  return new Response(image, {
    status: 200,
    headers: {
      "content-type": webp ? "image/webp" : "image/png",
      "cache-control": "public, max-age=300",
      "x-cruxx-card-count": String(images.length),
      "x-cruxx-rev-ids": revIds.join(","),
    },
  });
}
