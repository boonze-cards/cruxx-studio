import { NextResponse } from "next/server";
import { db, ensureDb } from "@/lib/db";

/**
 * Category registry — fully user-customizable: rename colors, add new,
 * delete (characters keep their category string; registry entry only).
 */

export async function GET() {
  try {
    await ensureDb();
    const result = await db.execute(
      `SELECT c.name, c.color, c.description,
                (SELECT COUNT(*) FROM characters ch WHERE ch.category = c.name) AS usage_count
           FROM categories c
          ORDER BY c.name ASC`
    );
    return NextResponse.json(
      result.rows.map((row) => ({
        name: String(row.name),
        color: String(row.color),
        description: String(row.description ?? ""),
        usage_count: Number(row.usage_count ?? 0),
      }))
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await ensureDb();
    const body = await request.json();

    const name = String(body?.name ?? "").trim();
    if (!name) {
      return NextResponse.json({ error: "name is required" }, { status: 400 });
    }
    const color = /^#[0-9a-fA-F]{3,8}$/.test(String(body?.color ?? ""))
      ? String(body.color)
      : undefined;
    const description = String(body?.description ?? "").trim();

    // ensureCategory preserves existing rows; this full upsert lets users
    // re-theme an existing category (color/description edits).
    await db.execute({
      sql: `INSERT INTO categories (name, color, description) VALUES (?, ?, ?)
            ON CONFLICT(name) DO UPDATE SET
              color = excluded.color,
              description = excluded.description`,
      args: [name, color ?? "#22d3ee", description],
    });

    return NextResponse.json({ success: true, name });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    await ensureDb();
    const { searchParams } = new URL(request.url);
    const name = searchParams.get("name");
    if (!name) {
      return NextResponse.json({ error: "Missing name" }, { status: 400 });
    }
    await db.execute({
      sql: "DELETE FROM categories WHERE name = ?",
      args: [name],
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
