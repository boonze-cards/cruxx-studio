import { NextResponse } from "next/server";
import { sql, ensureDb } from "@/lib/db";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

async function requireAdmin(request: Request): Promise<boolean> {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  return (await verifySessionToken(match?.[1] ?? null)) !== null;
}

/** Revision history of one card (character → variant → revs × tiers). */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ card_id: string }> }
) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { card_id } = await params;

  await ensureDb();
  const rows = await sql`
    SELECT rev_id, schema_version, variants, inputs, engine, created_at
    FROM revisions WHERE card_id = ${card_id}
    ORDER BY created_at DESC`;

  return NextResponse.json({
    card_id,
    revisions: rows.map((r) => {
      const variants = (typeof r.variants === "string" ? JSON.parse(r.variants) : r.variants ?? {}) as Record<string, string>;
      const inputs = typeof r.inputs === "string" ? JSON.parse(r.inputs) : r.inputs ?? {};      return {
        rev_id: r.rev_id,
        schema_version: r.schema_version,
        tiers: Object.keys(variants),
        variants,
        engine: (inputs as { engine?: string }).engine ?? r.engine,
        image_hash: (inputs as { image_hash?: string }).image_hash ?? null,
        edited: Boolean((inputs as { edit_hash?: string }).edit_hash ?? (inputs as { edit?: unknown }).edit),
        created_at: r.created_at.toISOString(),
      };
    }),
  });
}
