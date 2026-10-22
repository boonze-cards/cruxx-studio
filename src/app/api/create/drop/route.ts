import { NextResponse } from "next/server";
import { sql, ensureDb } from "@/lib/db";
import { authorizeApiRequest } from "@/lib/publicApi";
import { getObject } from "@/lib/storage";
import { resolveEdition } from "@/lib/editions";

/**
 * GET /api/create/drop — up to three baked cards in ONE combined PNG
 * (horizontal drop, 24px gutters, alternating vertical stagger).
 *
 *   ?characters=a,b,c       (default: three most-recently published characters)
 *   &edition=Common
 *
 * Auth + caching identical to /api/create/card.
 */

interface Pick {
  character_id: string;
  rev_id: string;
}

export async function GET(request: Request) {
  const auth = await authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const url = new URL(request.url);
  const edition = resolveEdition(url.searchParams.get("edition"));
  const requested = (url.searchParams.get("characters") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);

  await ensureDb();

  const findFor = (characterId: string) => sql`
    SELECT character_id, rev_id
    FROM cards
    WHERE character_id = ${characterId}
      AND status = 'published' AND rev_id IS NOT NULL
    ORDER BY updated_at DESC LIMIT 1`;

  let picks: Pick[];
  if (requested.length > 0) {
    const rows = await Promise.all(requested.map((id) => findFor(id)));
    picks = rows.map((r) => r[0]).filter(Boolean) as Pick[];
  } else {
    picks = (await sql`
      SELECT DISTINCT ON (character_id) character_id, rev_id
      FROM cards
      WHERE status = 'published' AND rev_id IS NOT NULL
      ORDER BY character_id, updated_at DESC
      LIMIT 3`) as Pick[];
  }

  if (picks.length === 0) {
    return NextResponse.json({ error: "No published cards" }, { status: 404 });
  }

  const { default: sharp } = await import("sharp");
  const STAGGER = 24;
  const GAP = 24;

  const pngBuffers: Buffer[] = [];
  for (const pick of picks) {
    const revRows = await sql`
      SELECT variants FROM revisions WHERE rev_id = ${pick.rev_id}`;
    const rawVariants = revRows[0]?.variants;
    const variants = (typeof rawVariants === "string" ? JSON.parse(rawVariants) : rawVariants ?? {}) as Record<string, string>;
    const key = variants[edition.id];
    if (!key) continue;
    const obj = await getObject(key);
    if (!obj) continue;
    pngBuffers.push(Buffer.from(obj.bytes));
  }

  if (pngBuffers.length === 0) {
    return NextResponse.json(
      { error: `Edition not baked: ${edition.id}` },
      { status: 404 }
    );
  }

  const CARD_W = 750;
  const CARD_H = 1050;
  const sheetW = pngBuffers.length * CARD_W + (pngBuffers.length - 1) * GAP;
  const sheetH = CARD_H + STAGGER * 3; // stagger headroom top + bottom
  const composites = pngBuffers.map((input, i) => ({
    input,
    left: i * (CARD_W + GAP),
    top: STAGGER + (i % 2 === 1 ? STAGGER : 0),
  }));

  const png = await sharp({
    create: {
      width: sheetW,
      height: sheetH,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(composites)
    .png()
    .toBuffer();

  return new Response(png, {
    status: 200,
    headers: {
      "content-type": "image/png",
      "cache-control": "public, max-age=300",
    },
  });
}
