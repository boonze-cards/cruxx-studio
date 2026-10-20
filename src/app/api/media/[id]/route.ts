import { ensureDb, db } from "@/lib/db";


/** Public read of one stored image (bytes live in the db). */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    await ensureDb();
    const { rows } = await db.execute({
      sql: "SELECT mime, bytes FROM media WHERE media_id = ?",
      args: [id],
    });
    if (rows.length === 0) return new Response("Not found", { status: 404 });
    const mime = String(rows[0].mime);
    const raw = rows[0].bytes as unknown;
    const buf =
      raw instanceof ArrayBuffer
        ? Buffer.from(new Uint8Array(raw))
        : raw instanceof Uint8Array
          ? Buffer.from(raw)
          : Buffer.from(String(raw) ?? "", "binary");
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": mime,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new Response("Media read failed", { status: 500 });
  }
}
