import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ADMIN_USERNAME, adminPassword, authSecret } from "@/config/auth";
import { SESSION_COOKIE, createSessionToken } from "@/lib/auth";
import { SESSION_TTL_MS } from "@/config/auth";

const FAILED_LOGIN_DELAY_MS = 1_000;

/** Compares digests, so neither length nor content changes the timing. */
function matches(given: unknown, expected: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return typeof given === "string" && timingSafeEqual(digest(given), digest(expected));
}

export async function POST(request: Request) {
  const expectedPassword = adminPassword();
  if (!expectedPassword || !authSecret()) {
    console.error("[auth] STUDIO_PASSWORD (12+ characters) and AUTH_SECRET (32+ characters) must be set");
    return NextResponse.json(
      { error: "Sign-in is off until this Studio's password is set up" },
      { status: 503 }
    );
  }

  let body: { username?: unknown; password?: unknown } | null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Always check both, so the answer does not reveal which one was wrong.
  const userOk = matches(body?.username, ADMIN_USERNAME);
  const passOk = matches(body?.password, expectedPassword);

  if (!userOk || !passOk) {
    await new Promise((resolve) => setTimeout(resolve, FAILED_LOGIN_DELAY_MS));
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
