import { NextResponse } from "next/server";
import { ADMIN_PASSWORD, ADMIN_USERNAME } from "@/config/auth";
import { SESSION_COOKIE, createSessionToken } from "@/lib/auth";
import { SESSION_TTL_MS } from "@/config/auth";

export async function POST(request: Request) {
  let body: { username?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const username = body.username ?? "";
  const password = body.password ?? "";

  // Constant-time-ish compare: always verify both against the same path.
  const userOk = username === ADMIN_USERNAME;
  const passOk = password === ADMIN_PASSWORD;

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
