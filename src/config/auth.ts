import "server-only";

/**
 * Hardcoded server-side credentials.
 * The session cookie is HMAC-signed, so the plaintext password never leaves
 * this file and is never compared against anything the client controls.
 *
 * Change these two values here to rotate credentials.
 */
export const ADMIN_USERNAME = "admin" as const;
export const ADMIN_PASSWORD = "lewadmin" as const;

/** Session lifetime: 7 days */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
