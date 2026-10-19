import { NextResponse } from "next/server";
import {
  createLoginRequest,
  fireWebhook,
  getLoginRequest,
  publicOrigin,
} from "@/lib/discordAuth";

/**
 * POST — starts a Discord-gated login request:
 * creates the pending row, posts the approval message into the webhook
 * channel and returns the polling token for the browser (NOT a session).
 *
 * GET ?token= — poll the request status from the login page.
 */

export async function POST(request: Request) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    const ua = request.headers.get("user-agent");

    const { token, code, expiresAt } = await createLoginRequest(ip, ua);

    const origin = publicOrigin(request);
    const fired = await fireWebhook({
      token,
      code,
      ip,
      ua,
      origin,
      approveUrl: `${origin}/api/auth/discord-approve?token=${encodeURIComponent(token)}&action=approve`,
      denyUrl: `${origin}/api/auth/discord-approve?token=${encodeURIComponent(token)}&action=deny`,
    });

    if (!fired.ok) {
      return NextResponse.json(
        { error: fired.error ?? "Webhook delivery failed" },
        { status: 503 }
      );
    }

    return NextResponse.json({ token, code, expires_at: expiresAt });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Request failed" },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  try {
    const token = new URL(request.url).searchParams.get("token") ?? "";
    if (!token) {
      return NextResponse.json({ error: "token is required" }, { status: 400 });
    }
    const row = await getLoginRequest(token);
    if (!row) {
      return NextResponse.json({ error: "Unknown request" }, { status: 404 });
    }
    return NextResponse.json({
      status: row.status,
      code: row.code,
      expires_at: row.expires_at,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Poll failed" },
      { status: 500 }
    );
  }
}
