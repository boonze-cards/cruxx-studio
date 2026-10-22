import { NextResponse } from "next/server";
import { listObjects, type ObjectSummary } from "@/lib/storage";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

/**
 * GET /api/storage/list?prefix= — one directory level of the object store
 * for the Asset Directory explorer (admin session).
 */
export async function GET(request: Request) {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if ((await verifySessionToken(match?.[1] ?? null)) === null) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const prefix = new URL(request.url).searchParams.get("prefix") ?? "";
  try {
    const { prefixes, objects, truncated }: {
      prefixes: string[];
      objects: ObjectSummary[];
      truncated: boolean;
    } = await listObjects(prefix);
    return NextResponse.json({
      prefix,
      prefixes: prefixes.filter((p) => p !== prefix),
      objects,
      truncated,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Object store unreachable" },
      { status: 502 }
    );
  }
}
