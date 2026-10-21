import { NextResponse } from "next/server";
import { sql, ensureDb, SCHEMA_VERSION } from "@/lib/db";
import { putObject } from "@/lib/storage";
import { sha256HexBytes, sha256Text } from "@/lib/hash";
import { EDITIONS } from "@/lib/editions";
import { BAR_SPEC_VERSION } from "@/lib/cardSvg";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

/**
 * POST /api/admin/cards/<id>/publish — persist a client-baked publish.
 *
 * The designer's browser sends every tier'sPNG (data-URL) plus the artwork
 * hash it used. The server derives rev_id = sha256(every render input incl.
 * tier content hashes + engine), writes each artifact write-once into the
 * object store under cards/<rev_id>/<Tier>.png, and appends the revision row.
 * Re-publishing identical inputs is a no-op; drift is impossible because the
 * hash inputs ARE the bytes.
 */

async function requireAdmin(request: Request): Promise<boolean> {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  return (await verifySessionToken(match?.[1] ?? null)) !== null;
}

interface PublishBody {
  tiers?: Record<string, string>; // label → data:url
  image_hash?: string;
}

const DATA_PREFIX = "data:image/png;base64,";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ card_id: string }> }
) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { card_id } = await params;

  let body: PublishBody;
  try {
    body = (await request.json()) as PublishBody;
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }

  const engine = request.headers.get("user-agent") ?? "unknown";

  await ensureDb();
  const cardRows = await sql`
    SELECT card_id, character_id, area, variant, edition, image, image_hash
    FROM cards WHERE card_id = ${card_id}`;
  if (cardRows.length === 0) {
    return NextResponse.json({ error: "Card not found" }, { status: 404 });
  }
  const card = cardRows[0];

  if (!card.image) {
    return NextResponse.json({ error: "Card has no artwork" }, { status: 409 });
  }

  const tiersIn = body.tiers ?? {};
  const valid = EDITIONS.filter((e) => typeof tiersIn[e.id] === "string");
  if (valid.length === 0) {
    return NextResponse.json({ error: "No valid tier payloads" }, { status: 400 });
  }

  // Decode + server-side hash every tier (content is authoritative, not trusts).
  const decoded = new Map<string, Uint8Array>();
  for (const edition of valid) {
    const dataUrl = String(tiersIn[edition.id]);
    if (!dataUrl.startsWith(DATA_PREFIX)) {
      return NextResponse.json(
        { error: `Tier ${edition.id} is not a PNG data URL` },
        { status: 400 }
      );
    }
    let bytes: Uint8Array;
    try {
      bytes = Uint8Array.from(
        atob(dataUrl.slice(DATA_PREFIX.length)),
        (c) => c.charCodeAt(0)
      );
    } catch {
      return NextResponse.json(
        { error: `Tier ${edition.id} failed to decode` },
        { status: 400 }
      );
    }
    decoded.set(edition.id, bytes);
  }

  // 1. Fingerprint: every input of the render, deterministically ordered.
  const inputs: Record<string, unknown> = {
    schema_version: SCHEMA_VERSION,
    bar_spec: BAR_SPEC_VERSION,
    card_id, // (not part of visual output but keeps ids distinct per card)
    character_id: card.character_id,
    area: card.area,
    variant: card.variant,
    default_edition: card.edition,
    image_key: card.image,
    image_hash: body.image_hash ?? card.image_hash ?? "",
    engine,
    tiers: Object.fromEntries(
      valid.map((e) => [e.id, sha256HexBytes(decoded.get(e.id) as Uint8Array)])
    ),
  };
  const canonical = JSON.stringify(inputs, Object.keys(inputs).sort());
  const revId = `r_${sha256Text(canonical).slice(0, 40)}`;

  // 2. Immutable artifacts — write-once under cards/<rev_id>/.
  const variants: Record<string, string> = {};
  for (const edition of valid) {
    const key = `cards/${revId}/${edition.id}.png`;
    await putObject(key, decoded.get(edition.id) as Uint8Array, "image/png");
    variants[edition.id] = key;
  }

  // 3. Revision row (write-once) + card promotion.
  await sql`
    INSERT INTO revisions (rev_id, card_id, schema_version, inputs, variants, engine)
    VALUES (${revId}, ${card_id}, ${SCHEMA_VERSION}, ${JSON.stringify(inputs)}::jsonb,
            ${JSON.stringify(variants)}::jsonb, ${engine})
    ON CONFLICT (rev_id) DO NOTHING`;

  await sql`
    UPDATE cards
    SET status = 'published', rev_id = ${revId}, updated_at = now()
    WHERE card_id = ${card_id}`;

  return NextResponse.json({
    rev_id: revId,
    variants,
    noop: false,
    engine,
    schema_version: SCHEMA_VERSION,
  });
}
