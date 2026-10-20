import { NextResponse } from "next/server";
import { db, ensureDb } from "@/lib/db";
import { randomUUID } from "node:crypto";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";


const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_BYTES = 6 * 1024 * 1024; // 6MB — enough for 4K stills, kind to a 1GB box

/**
 * Upload an image into the database (fg / bg artwork lives in-db only).
 * Serves the character modal "Upload" buttons; returns a URL the template
 * can consume: /api/media/<id> (also embed-friendly as a data URI server-side).
 * Writes are admin-session-only; reads stay public (card assets).
 */
export async function POST(request: Request) {
  const user = await verifySessionToken(
    request.headers
      .get("cookie")
      ?.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1] ?? null
  );
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    await ensureDb();
    let bytes: Buffer | null = null;
    let mime = "";
    let label = "";

    const contentType = request.headers.get("content-type") ?? "";
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Missing file field" }, { status: 400 });
      }
      bytes = Buffer.from(await file.arrayBuffer());
      mime = file.type || "application/octet-stream";
      label = file.name.replace(/\.[^.]+$/, "").slice(0, 80);
    } else {
      const body = (await request.json().catch(() => ({}))) as {
        data?: string; // base64 (without data: prefix)
        mime?: string;
        label?: string;
      };
      if (!body.data || !body.mime) {
        return NextResponse.json({ error: "Missing data/mime" }, { status: 400 });
      }
      bytes = Buffer.from(body.data, "base64");
      mime = body.mime;
      label = String(body.label ?? "").slice(0, 80);
    }

    if (!ALLOWED_MIME.has(mime)) {
      return NextResponse.json(
        { error: `Unsupported type ${mime} — png/jpeg/webp only` },
        { status: 415 }
      );
    }
    if (bytes.length === 0 || bytes.length > MAX_BYTES) {
      return NextResponse.json(
        { error: `Image must be 1B–${MAX_BYTES} bytes` },
        { status: 413 }
      );
    }

    // Dimensions via sharp (best-effort; null on failure)
    let width: number | null = null;
    let height: number | null = null;
    try {
      const { default: sharp } = await import("sharp");
      const meta = await sharp(bytes).metadata();
      width = meta.width ?? null;
      height = meta.height ?? null;
    } catch {
      /* dimensions stay null */
    }

    const mediaId = `m_${randomUUID().replaceAll("-", "").slice(0, 18)}`;
    await db.execute({
      sql: `INSERT INTO media (media_id, label, mime, bytes, width, height)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [mediaId, label, mime, bytes, width, height],
    });

    return NextResponse.json({
      media_id: mediaId,
      url: `/api/media/${mediaId}`,
      mime,
      width,
      height,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** List recent uploads (admin convenience — e.g. picking existing art). */
export async function GET() {
  try {
    await ensureDb();
    const { rows } = await db.execute(
      `SELECT media_id, label, mime, width, height, created_at
         FROM media ORDER BY created_at DESC LIMIT 60`
    );
    return NextResponse.json(
      rows.map((r: Record<string, unknown>) => ({
        media_id: String(r.media_id),
        url: `/api/media/${String(r.media_id)}`,
        label: String(r.label ?? ""),
        mime: String(r.mime),
        width: r.width == null ? null : Number(r.width),
        height: r.height == null ? null : Number(r.height),
        created_at: String(r.created_at ?? ""),
      }))
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
