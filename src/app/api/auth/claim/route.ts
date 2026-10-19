import { NextResponse } from "next/server";
import { ADMIN_USERNAME } from "@/config/auth";
import { SESSION_COOKIE, createSessionToken } from "@/lib/auth";
import { SESSION_TTL_MS } from "@/config/auth";
import { claimLoginRequest } from "@/lib/discordAuth";

/**
 * POST — consumes an APPROVED login request exactly once and issues the
 * real session cookie. This is the only step that mints a session from the
 * Discord approval; the approve link itself never carries one.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { token?: string };
    const token = String(body.token ?? "");
    if (!token) {
      return NextResponse.json({ error: "token is required" }, { status: 400 });
    }

    const outcome = await claimLoginRequest(token);
    if (!outcome.ok) {
      const messages: Record<string, string> = {
        missing: "Request not found — it may have expired",
        "not-approved": "Request not approved (or expired) — start again",
        claimed: "Request was already used",
      };
      return NextResponse.json(
        { error: messages[outcome.reason] ?? "Not claimable" },
        { status: 409 }
      );
    }

    const sessionToken = await createSessionToken(ADMIN_USERNAME);
    const response = NextResponse.json({ ok: true, username: ADMIN_USERNAME });
    response.cookies.set(SESSION_COOKIE, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
      secure: process.env.NODE_ENV === "production",
    });
    return response;
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Claim failed" },
      { status: 500 }
    );
  }
}
