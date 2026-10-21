import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

/**
 * Auth gate for the whole app:
 *  - unauthenticated API requests get a JSON 401
 *  - unauthenticated page requests are redirected to /login
 *  - exemptions: auth routes, media reads (public asset URLs used by cards)
 *    and the guarded public card-render API (token+origin enforced downstream)
 */
const PUBLIC_PREFIXES = ["/api/auth", "/api/media", "/api/create"];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next();
  }
  const cookie = request.cookies.get(SESSION_COOKIE)?.value;
  const user = await verifySessionToken(cookie);
  if (process.env.NODE_ENV === "development") {
    console.log(
      `[gate] ${request.method} ${pathname} cookie=${cookie ? "yes" : "NO"} → ${
        user ? "allow" : pathname.startsWith("/api") ? "401" : "→/login"
      }`
    );
  }

  if (pathname.startsWith("/api")) {
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.next();
  }

  if (pathname === "/login") {
    if (user) return NextResponse.redirect(new URL("/", request.url));
    return NextResponse.next();
  }

  if (!user) {
    const login = new URL("/login", request.url);
    return NextResponse.redirect(login);
  }

  return NextResponse.next();
}

export const config = {
  // Skip auth endpoints, Next internals and static assets
  matcher: [
    "/((?!api/auth|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|ico|css|js|map|woff2?)$).*)",
  ],
};
