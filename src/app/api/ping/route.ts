import { NextResponse } from "next/server";
import { sql, ensureDb } from "@/lib/db";
import { authorizeApiRequest } from "@/lib/publicApi";

/**
 * GET|POST /api/ping — database keep-awake probe (Bearer-token guarded).
 *
 * Layerbase free tier sleeps on idle; a scheduled caller (cron-job.org with
 * `Authorization: Bearer cx_…`) pings this endpoint on a timer. Touching the
 * database here counts as activity, so the ledger stays warm.
 */

async function ping(request: Request) {
  const auth = await authorizeApiRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const start = Date.now();
  await ensureDb();
  const [chars] = await sql`SELECT count(*)::int AS n FROM characters`;
  const [cards] = await sql`SELECT count(*)::int AS n FROM cards`;
  const [revs] = await sql`SELECT count(*)::int AS n FROM revisions`;

  return NextResponse.json(
    {
      ok: true,
      took_ms: Date.now() - start,
      characters: chars?.n ?? 0,
      cards: cards?.n ?? 0,
      revisions: revs?.n ?? 0,
    },
    { status: 200 }
  );
}

export async function GET(request: Request) {
  return ping(request);
}

export async function POST(request: Request) {
  return ping(request);
}
