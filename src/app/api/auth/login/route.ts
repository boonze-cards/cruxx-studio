import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ADMIN_PASSWORD, ADMIN_USERNAME } from "@/config/auth";
import { SESSION_COOKIE, authConfigured, createSessionToken } from "@/lib/auth";
import { SESSION_TTL_MS } from "@/config/auth";

/** Constant-time compare: hash both sides so lengths always match. */
function same(a: string, b: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

export async function POST(request: Request) {
  if (!ADMIN_PASSWORD || !authConfigured()) {
    return NextResponse.json(
      { error: "Login is not configured: set ADMIN_PASSWORD and AUTH_SECRET" },
      { status: 503 }
    );
  }

  let body: { username?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const username = body.username ?? "";
  const password = body.password ?? "";

  // Always verify both, so timing doesn't reveal which one was wrong.
  const userOk = same(username, ADMIN_USERNAME);
  const passOk = same(password, ADMIN_PASSWORD);

  if (!userOk || !passOk) {
    return NextResponse.json(
      { error: "Invalid username or password" },
      { status: 401 }
    );
  }

  const token = await createSessionToken(ADMIN_USERNAME);
  const response = NextResponse.json({ ok: true, username: ADMIN_USERNAME });
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
    secure: process.env.NODE_ENV === "production",
  });
  return response;
}
