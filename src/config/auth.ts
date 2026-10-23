import "server-only";

/**
 * Server-side admin credentials, from the environment (never committed):
 *
 *   ADMIN_USERNAME  default "admin"
 *   ADMIN_PASSWORD  required: without it nobody can log in
 *   AUTH_SECRET     required: HMAC key for session cookies (src/lib/auth.ts)
 *
 * Rotate by changing the env vars and redeploying. Changing AUTH_SECRET
 * also signs everyone out.
 */
export const ADMIN_USERNAME = process.env.ADMIN_USERNAME?.trim() || "admin";
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

/** Session lifetime: 7 days */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
