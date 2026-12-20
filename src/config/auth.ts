import "server-only";

/**
 * Admin sign-in, read from the environment:
 *   STUDIO_USERNAME  (optional, "admin" when unset)
 *   STUDIO_PASSWORD  (required in production, 12 characters or more)
 *   AUTH_SECRET      (required in production, 32 characters or more)
 *
 * The fallbacks below are in the repository, so they work only outside
 * production. A live Studio without its own values refuses every sign-in.
 */
const isProduction = process.env.NODE_ENV === "production";

const MIN_PASSWORD_LENGTH = 12;
const MIN_SECRET_LENGTH = 32;

export const ADMIN_USERNAME = process.env.STUDIO_USERNAME || "admin";

/** The admin password, or null when this deployment has no safe one. */
export function adminPassword(): string | null {
  const value = process.env.STUDIO_PASSWORD ?? "";
  if (!isProduction) return value || "lewadmin";
  return value.length >= MIN_PASSWORD_LENGTH ? value : null;
}

/** The session-signing secret, or null when this deployment has no safe one. */
export function authSecret(): string | null {
  const value = process.env.AUTH_SECRET ?? "";
  if (!isProduction) return value || "studio-dev-secret-for-local-use-only";
  return value.length >= MIN_SECRET_LENGTH ? value : null;
}

/** Session lifetime: 7 days */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
