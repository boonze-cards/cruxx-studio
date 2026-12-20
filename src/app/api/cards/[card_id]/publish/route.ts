import { NextResponse } from "next/server";
import { logActivity, sql, ensureDb, SCHEMA_VERSION } from "@/lib/db";
import { putObject, deleteObject } from "@/lib/storage";
import { sha256HexBytes, sha256Text, canonicalize } from "@/lib/hash";
import { EDITIONS } from "@/lib/editions";
import { BAR_SPEC_VERSION } from "@/lib/cardSvg";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { sendToRenderer } from "@/lib/renderer";

export const maxDuration = 60;

/**
 * POST /api/admin/cards/<id>/publish — persist a client-baked publish.
 *
 * The designer's browser bakes every tier and sends PNGs; the server derives
 * rev_id = sha256(every render input incl. tier content hashes + engine),
 * writes each artifact write-once as cards/<rev_id>/<Tier>.png, appends the
 * revision row and promotes the card. Identical inputs re-publish as a no-op;
 * `force` hard-overwrites (prior revisions + artifacts wiped, no history).
 *
 * Two transports:
 *   A) direct:  { tiers: { <Edition>: "data:image/png;base64,…" } }
 *              (small assets / local use)
 *   B) staged:  { publish_id, tier, dataUrl, image_hash? }
 *              — one artifact per request; finish with /publish/finalize
 *                so bodies stay under infrastructure size limits (4.5MB).
 */

async function requireAdmin(request: Request): Promise<boolean> {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  return (await verifySessionToken(match?.[1] ?? null)) !== null;
}

const DATA_PREFIX = "data:image/png;base64,";

function decodePngDataUrl(dataUrl: string): { bytes: Uint8Array } | { error: string } {
  if (!dataUrl.startsWith(DATA_PREFIX)) {
    return { error: "not a PNG data URL" };
  }
  try {
    const bytes = Uint8Array.from(
      Buffer.from(dataUrl.slice(DATA_PREFIX.length), "base64")
    );
    if (bytes.length === 0) return { error: "empty payload" };
    return { bytes };
  } catch {
    return { error: "failed to decode" };
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ card_id: string }> }
) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { card_id } = await params;

  let body: {
    tiers?: Record<string, string>;
    publish_id?: string;
    tier?: string;
    dataUrl?: string;
    image_hash?: string;
    force?: boolean;
    /** sha256 of the studio's edited working image (raster editor) */
    edit_hash?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }

  await ensureDb();
  const cardRows = await sql`
    SELECT card_id, character_id, area, variant, edition, image, image_hash
    FROM cards WHERE card_id = ${card_id}`;
  if (cardRows.length === 0) {
    return NextResponse.json({ error: "Card not found" }, { status: 404 });
  }
  if (!cardRows[0].image) {
    return NextResponse.json({ error: "Card has no artwork" }, { status: 409 });
  }
  const card = cardRows[0];

  const engine = request.headers.get("user-agent") ?? "unknown";
  const imageHash = body.image_hash ?? card.image_hash ?? "";

  /* ── staged single-artifact mode ── */
  if (body.publish_id && body.tier && body.dataUrl) {
    const edition = EDITIONS.find((e) => e.id === body.tier);
    if (!edition) {
      return NextResponse.json({ error: `Unknown tier: ${body.tier}` }, { status: 400 });
    }
    const decoded = decodePngDataUrl(String(body.dataUrl));
    if ("error" in decoded) {
      return NextResponse.json({ error: `Tier ${body.tier}: ${decoded.error}` }, { status: 400 });
    }
    await sql`
      INSERT INTO publish_staging (publish_id, card_id, tier, data, content_hash)
      VALUES (${body.publish_id}, ${card_id}, ${edition.id}, ${Buffer.from(decoded.bytes)},
              ${sha256HexBytes(decoded.bytes)})
      ON CONFLICT (publish_id, tier) DO UPDATE
        SET data = excluded.data, content_hash = excluded.content_hash, created_at = now()`;
    return NextResponse.json({ staged: edition.id });
  }

  /* ── direct multi-tier mode ── */
  const tiersIn = body.tiers ?? {};
  const valid = EDITIONS.filter((e) => typeof tiersIn[e.id] === "string");
  if (valid.length === 0) {
    return NextResponse.json({ error: "No valid tier payloads" }, { status: 400 });
  }
  const decoded = new Map<string, Uint8Array>();
  for (const edition of valid) {
    const piece = decodePngDataUrl(String(tiersIn[edition.id]));
    if ("error" in piece) {
      return NextResponse.json(
        { error: `Tier ${edition.id}: ${piece.error}` },
        { status: 400 }
      );
    }
    decoded.set(edition.id, piece.bytes);
  }

  const cardRow = cardRows[0] as unknown as {
    card_id: string;
    character_id: string;
    area: string;
    variant: string;
    edition: string;
    image: string;
  };

  return finalizeRevision({
    request,
    engine,
    imageHash,
    card: cardRow,
    tierContents: [...decoded.entries()].map(([tier, bytes]) => ({
      tier,
      bytes,
      hash: sha256HexBytes(bytes),
    })),
    editHash: body.edit_hash,
    force: body.force === true,
  });
}

/**
 * Shared finalize: fingerprint → optional force-wipe → write-once artifacts
 * → revision row → card promotion. Also used by /publish/finalize with
 * tiers recovered from publish_staging.
 */
export async function finalizeRevision(opts: {
  request?: Request;
  engine: string;
  imageHash: string;
  card: {
    card_id: string;
    character_id: string;
    area: string;
    variant: string;
    edition: string;
    image: string;
  };
  tierContents: Array<{ tier: string; bytes: Uint8Array; hash: string }>;
  /** sha256 of the edited working image — part of the fingerprint */
  editHash?: string;
  force: boolean;
}): Promise<NextResponse> {
  const { engine, imageHash, card, tierContents, editHash, force } = opts;

  const inputs: Record<string, unknown> = {
    schema_version: SCHEMA_VERSION,
    bar_spec: BAR_SPEC_VERSION,
    card_id: card.card_id,
    character_id: card.character_id,
    area: card.area,
    variant: card.variant,
    default_edition: card.edition,
    image_key: card.image,
    image_hash: imageHash,
    engine,
    edit_hash: editHash ?? "",
    tiers: Object.fromEntries(tierContents.map(({ tier, hash }) => [tier, hash])),
  };
  const revId = `r_${sha256Text(canonicalize(inputs)).slice(0, 40)}`;
  const wrote: Array<{ key: string; bytes: Uint8Array }> = [];
  const variants: Record<string, string> = {};

  try {
    if (force) {
      const prior = await sql`
        SELECT rev_id, variants FROM revisions WHERE card_id = ${card.card_id}`;
      for (const row of prior) {
        const priorVariants = (row.variants ?? {}) as Record<string, string>;
        for (const key of Object.values(priorVariants)) {
          await deleteObject(key).catch(() => undefined);
        }
      }
      await sql`DELETE FROM revisions WHERE card_id = ${card.card_id}`;
    }

    for (const { tier, bytes } of tierContents) {
      const key = `cards/${revId}/${tier}.png`;
      await putObject(key, bytes, "image/png");
      wrote.push({ key, bytes });
      variants[tier] = key;
    }

    await sql`
      INSERT INTO revisions (rev_id, card_id, schema_version, inputs, variants, engine)
      VALUES (${revId}, ${card.card_id}, ${SCHEMA_VERSION}, ${sql.json(inputs as unknown as Parameters<typeof sql.json>[0])},
              ${sql.json(variants)}, ${engine})
      ON CONFLICT (rev_id) DO NOTHING`;

    await sql`
      UPDATE cards
      SET status = 'published', rev_id = ${revId}, renderer_error = NULL, updated_at = now()
      WHERE card_id = ${card.card_id}`;

    await logActivity(force ? "publish.overwrite" : "publish.published", card.card_id, {
      rev_id: revId,
      character_id: card.character_id,
      variant: card.variant,
      tiers: Object.keys(variants),
      edited: Boolean(editHash),
    });
  } catch (error) {
    // best-effort cleanup of freshly written artifacts so a failed publish
    // never leaves half a revision behind
    for (const { key } of wrote) {
      await deleteObject(key).catch(() => undefined);
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Publish failed" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    rev_id: revId,
    variants,
    noop: false,
    engine,
    schema_version: SCHEMA_VERSION,
    renderer: await sendToRenderer(card.card_id),
  });
}
