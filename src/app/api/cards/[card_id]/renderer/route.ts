import { NextResponse } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { sendToRenderer } from "@/lib/renderer";

export const maxDuration = 60;

/** POST /api/cards/<id>/renderer — send the published revision to Cruxx Core (again). */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ card_id: string }> }
) {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if ((await verifySessionToken(match?.[1] ?? null)) === null) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { card_id } = await params;
  const renderer = await sendToRenderer(card_id);
  if (renderer.state === "off") {
    return NextResponse.json({ error: "No renderer is configured" }, { status: 503 });
  }
  return NextResponse.json({ renderer, error: renderer.error }, { status: renderer.state === "sent" ? 200 : 502 });
}
