import { NextResponse } from "next/server";
import { db, ensureDb } from "@/lib/db";
import { loadTemplates } from "@/lib/queries";
import { sanitizeVariables } from "@/lib/svgFactory";

export async function GET() {
  try {
    await ensureDb();
    return NextResponse.json(await loadTemplates());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await ensureDb();
    const body = await request.json();

    const template_id = String(body?.template_id ?? "").trim();
    const name = String(body?.name ?? "").trim();
    const svg_content = String(body?.svg_content ?? "");
    const viewbox = String(body?.viewbox ?? "").trim() || "0 0 750 1050";

    const problems: string[] = [];
    if (!template_id) problems.push("template_id is required");
    if (!/^[a-zA-Z0-9_-]+$/.test(template_id))
      problems.push("template_id may only contain letters, digits, - and _");
    if (!name) problems.push("name is required");
    if (!svg_content.trim()) problems.push("svg_content is required");
    if (problems.length > 0) {
      return NextResponse.json({ error: problems.join("; ") }, { status: 400 });
    }

    const variables = sanitizeVariables(body?.variables);

    await db.execute({
      sql: `INSERT INTO templates (
              template_id, name, description, target_rarity, viewbox, variables, svg_content, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            ON CONFLICT(template_id) DO UPDATE SET
              name = excluded.name,
              description = excluded.description,
              target_rarity = excluded.target_rarity,
              viewbox = excluded.viewbox,
              variables = excluded.variables,
              svg_content = excluded.svg_content,
              updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
      args: [
        template_id,
        name,
        String(body?.description ?? ""),
        String(body?.target_rarity ?? "ALL").trim() || "ALL",
        viewbox,
        JSON.stringify(variables),
        svg_content,
      ],
    });

    return NextResponse.json({ success: true, template_id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    await ensureDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("template_id");
    if (!id) {
      return NextResponse.json({ error: "Missing template_id" }, { status: 400 });
    }

    await db.execute({
      sql: "DELETE FROM templates WHERE template_id = ?",
      args: [id],
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
