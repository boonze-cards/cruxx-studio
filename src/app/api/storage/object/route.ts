import { NextResponse } from "next/server";
import { getObject } from "@/lib/storage";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

/**
 * GET /api/storage/object?key= — admin-only raw object fetch used by the
 * Asset Directory explorer for previews and downloads.
 */
export async function GET(request: Request) {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if ((await verifySessionToken(match?.[1] ?? null)) === null) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const key = new URL(request.url).searchParams.get("key");
  if (!key) {
    return NextResponse.json({ error: "Missing key" }, { status: 400 });
  }
  try {
    const object = await getObject(key);
    if (!object) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return new Response(object.bytes as BodyInit, {
      headers: {
        "content-type": object.mime,
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Object store unreachable" },
      { status: 502 }
    );
  }
}
