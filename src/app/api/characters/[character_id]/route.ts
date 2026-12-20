import { NextResponse } from "next/server";
import { logActivity, sql, ensureDb } from "@/lib/db";
import { deleteObject } from "@/lib/storage";
import { rendererStatus } from "@/lib/renderer";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { AREA_OPTIONS } from "@/lib/areas";

async function requireAdmin(request: Request): Promise<boolean> {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  return (await verifySessionToken(match?.[1] ?? null)) !== null;
}

interface FullRevision {
  rev_id: string;
  schema_version: number;
  card_id: string;
  tiers: string[];
  engine: string | null;
  image_hash: string | null;
  edited: boolean;
  variants: Record<string, string>;
  created_at: string;
}

/**
 * GET /api/characters/<character_id> — the full character dossier:
 * identity, every variant card (raw art + working image + hashes + keys),
 * every revision of every card (tiers, engine, baked keys), and totals.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ character_id: string }> }
) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { character_id } = await params;
  await ensureDb();

  const chars = await sql`
    SELECT character_id, name, area, created_at
    FROM characters WHERE character_id = ${character_id}`;
  if (chars.length === 0) {
    return NextResponse.json({ error: "Character not found" }, { status: 404 });
  }
  const character = chars[0];

  const cards = await sql`
    SELECT card_id, character_id, area, variant, edition,
           image, image_hash, edited_image, edit_hash,
           renderer_rev, renderer_error,
           status, rev_id, created_at, updated_at
    FROM cards WHERE character_id = ${character_id}
    ORDER BY created_at`;

  const cardIds = cards.map((c) => c.card_id);
  const revRows = cardIds.length
    ? await sql`
        SELECT rev_id, card_id, schema_version, variants, inputs, engine, created_at
        FROM revisions
        WHERE card_id = ANY(${cardIds})
        ORDER BY created_at DESC`
    : [];

  const byCard = new Map<string, FullRevision[]>();
  cardIds.forEach((id) => byCard.set(id, []));
  for (const r of revRows) {
    const variants = (typeof r.variants === "string"
      ? JSON.parse(r.variants)
      : r.variants ?? {}) as Record<string, string>;
    const inputs = typeof r.inputs === "string" ? JSON.parse(r.inputs) : r.inputs ?? {};
    byCard.get(r.card_id)?.push({
      rev_id: r.rev_id,
      schema_version: r.schema_version,
      card_id: r.card_id,
      tiers: Object.keys(variants),
      engine: (inputs as { engine?: string }).engine ?? r.engine,
      image_hash: (inputs as { image_hash?: string }).image_hash ?? null,
      edited: Boolean((inputs as { edit_hash?: string }).edit_hash),
      variants,
      created_at: r.created_at.toISOString(),
    });
  }

  const payload = {
    character: {
      character_id: character.character_id,
      name: character.name,
      area: character.area,
      created_at: character.created_at.toISOString(),
    },
    cards: cards.map((k) => ({
      card_id: k.card_id,
      character_id: k.character_id,
      area: k.area,
      variant: k.variant,
      edition: k.edition,
      image: k.image,
      image_hash: k.image_hash,
      edited_image: k.edited_image,
      edit_hash: k.edit_hash,
      renderer: rendererStatus(k),
      status: k.status,
      rev_id: k.rev_id,
      created_at: k.created_at.toISOString(),
      updated_at: k.updated_at.toISOString(),
      revisions: byCard.get(k.card_id) ?? [],
    })),
    totals: {
      variants: cards.length,
      published: cards.filter((k) => k.status === "published").length,
      revisions: revRows.length,
      artifacts: revRows.reduce(
        (n, r) =>
          n +
          Object.keys(
            typeof r.variants === "string" ? JSON.parse(r.variants) : r.variants ?? {}
          ).length,
        0
      ),
    },
  };
  return NextResponse.json(payload);
}

/** PATCH — rename (display name) or move area. character_id never changes. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ character_id: string }> }
) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { character_id } = await params;
  const body = (await request.json().catch(() => ({}))) as { name?: string; area?: string };
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : null;
  const area = typeof body.area === "string" && AREA_OPTIONS.includes(body.area) ? body.area : null;

  await ensureDb();
  const rows = await sql`
    UPDATE characters SET
      name = COALESCE(${name}, name),
      area = COALESCE(${area}, area)
    WHERE character_id = ${character_id}
    RETURNING character_id, name, area`;
  if (rows.length === 0) {
    return NextResponse.json({ error: "Character not found" }, { status: 404 });
  }
  await logActivity("character.updated", character_id, {
    name: name ?? undefined, area: area ?? undefined,
  });
  return NextResponse.json(rows[0]);
}

/**
 * DELETE — remove the character and EVERYTHING under it: every variant
 * card, every revision row, and every artifact in the object store
 * (raw art, working images, baked tiers). Body { confirm: character_id }
 * required — this cannot be undone.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ character_id: string }> }
) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { character_id } = await params;
  const body = (await request.json().catch(() => ({}))) as { confirm?: string };
  if (body.confirm !== character_id) {
    return NextResponse.json(
      { error: 'Send {"confirm": "<character_id>"} to delete' },
      { status: 409 }
    );
  }

  await ensureDb();
  const cards = await sql`
    SELECT card_id, image, edited_image FROM cards WHERE character_id = ${character_id}`;
  const cardIds = cards.map((c) => c.card_id);

  const keys = new Set<string>();
  for (const k of cards) {
    if (k.image) keys.add(k.image);
    if (k.edited_image) keys.add(k.edited_image);
  }
  if (cardIds.length) {
    const revRows = await sql`
      SELECT variants FROM revisions WHERE card_id = ANY(${cardIds})`;
    for (const r of revRows) {
      const variants = (typeof r.variants === "string"
        ? JSON.parse(r.variants)
        : r.variants ?? {}) as Record<string, string>;
      for (const v of Object.values(variants)) keys.add(v);
    }
  }
  for (const key of keys) await deleteObject(key).catch(() => undefined);

  if (cardIds.length) {
    await sql`DELETE FROM publish_staging WHERE card_id = ANY(${cardIds})`;
    await sql`DELETE FROM revisions WHERE card_id = ANY(${cardIds})`;
    await sql`DELETE FROM cards WHERE character_id = ${character_id}`;
  }
  const deleted = await sql`
    DELETE FROM characters WHERE character_id = ${character_id} RETURNING character_id`;
  if (deleted.length === 0) {
    return NextResponse.json({ error: "Character not found" }, { status: 404 });
  }
  await logActivity("character.deleted", character_id, {
    artifacts_removed: keys.size,
    cards: cardIds.length,
  });
  return NextResponse.json({ deleted: character_id, artifacts_removed: keys.size });
}
