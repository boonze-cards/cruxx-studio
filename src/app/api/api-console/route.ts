import { NextResponse } from "next/server";
import { ensureDb } from "@/lib/db";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import {
  getAllowedOrigins,
  issueToken,
  listTokens,
  revokeToken,
  setAllowedOrigins,
} from "@/lib/publicApi";


/** Admin portal for the public creation API: tokens + origin allow-list. */
async function requireAdmin(request: Request): Promise<boolean> {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  return (await verifySessionToken(match?.[1] ?? null)) !== null;
}

export async function GET(request: Request) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  await ensureDb();
  const [tokens, origins] = await Promise.all([listTokens(), getAllowedOrigins()]);
  return NextResponse.json({ tokens, origins });
}

export async function POST(request: Request) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as {
    action?: "issue" | "revoke" | "origins";
    name?: string;
    token_id?: string;
    origins?: string[];
  };

  try {
    await ensureDb();
    if (body.action === "issue") {
      const { record, token } = await issueToken(String(body.name ?? "bot"));
      return NextResponse.json({ record, token });
    }
    if (body.action === "revoke") {
      const ok = await revokeToken(String(body.token_id ?? ""));
      return ok
        ? NextResponse.json({ success: true })
        : NextResponse.json({ error: "Token not found or already revoked" }, { status: 404 });
    }
    if (body.action === "origins") {
      await setAllowedOrigins(Array.isArray(body.origins) ? body.origins : []);
      return NextResponse.json({ origins: await getAllowedOrigins() });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
