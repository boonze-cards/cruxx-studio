import { createHash, randomBytes } from "node:crypto";
import { db, ensureDb } from "@/lib/db";

/**
 * Public creation API guard — strictly token + origin.
 *
 * Tokens are minted in the admin portal (/api console), stored as SHA-256
 * hashes, and presented as `Authorization: Bearer cx_…`. Browser callers are
 * additionally constrained by the origin allow-list configured in the portal;
 * server-to-server calls (no Origin header) satisfy the token check alone.
 */

export interface ApiTokenRecord {
  token_id: string;
  name: string;
  token_prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export const SETTINGS_ORIGINS_KEY = "api_allowed_origins";

function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/** Mint a token; the raw secret is returned exactly once. */
export async function issueToken(name: string): Promise<{
  record: ApiTokenRecord;
  token: string;
}> {
  await ensureDb();
  const secret = randomBytes(32).toString("base64url");
  const token = `cx_${secret}`;
  const tokenId = `t_${randomBytes(8).toString("hex")}`;
  const prefix = token.slice(0, 11);
  await db.execute({
    sql: `INSERT INTO api_tokens (token_id, name, token_hash, token_prefix)
          VALUES (?, ?, ?, ?)`,
    args: [tokenId, name.slice(0, 80) || "bot", hashToken(token), prefix],
  });
  return {
    token,
    record: {
      token_id: tokenId,
      name: name.slice(0, 80) || "bot",
      token_prefix: prefix,
      created_at: new Date().toISOString(),
      last_used_at: null,
      revoked_at: null,
    },
  };
}

export async function revokeToken(tokenId: string): Promise<boolean> {
  await ensureDb();
  const result = await db.execute({
    sql: `UPDATE api_tokens SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE token_id = ? AND revoked_at IS NULL`,
    args: [tokenId],
  });
  return result.rowsAffected > 0;
}

export async function listTokens(): Promise<ApiTokenRecord[]> {
  await ensureDb();
  const { rows } = await db.execute(
    `SELECT token_id, name, token_prefix, created_at, last_used_at, revoked_at
       FROM api_tokens ORDER BY created_at DESC`
  );
  return rows.map((r) => ({
    token_id: String(r.token_id),
    name: String(r.name),
    token_prefix: String(r.token_prefix),
    created_at: String(r.created_at ?? ""),
    last_used_at: r.last_used_at ? String(r.last_used_at) : null,
    revoked_at: r.revoked_at ? String(r.revoked_at) : null,
  }));
}

/** Origin allow-list stored in app_settings (portal-editable). */
export async function getAllowedOrigins(): Promise<string[]> {
  await ensureDb();
  const { rows } = await db.execute({
    sql: "SELECT value FROM app_settings WHERE key = ?",
    args: [SETTINGS_ORIGINS_KEY],
  });
  if (rows.length === 0) return [];
  try {
    const parsed = JSON.parse(String(rows[0].value));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export async function setAllowedOrigins(origins: string[]): Promise<void> {
  await ensureDb();
  const clean = [
    ...new Set(
      origins
        .map((o) => o.trim().replace(/\/+$/, "").toLowerCase())
        .filter((o) => /^https?:\/\/.+$/.test(o) || o === "null")
    ),
  ];
  await db.execute({
    sql: `INSERT INTO app_settings (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET
            value = excluded.value,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    args: [SETTINGS_ORIGINS_KEY, JSON.stringify(clean)],
  });
}

export interface AuthResult {
  ok: boolean;
  status: number;
  error?: string;
}

/**
 * Request gate for /api/create/* endpoints:
 *   1. Authorization: Bearer <cx_…>  → 401 on missing/unknown/revoked
 *   2. Origin allow-list             → 403 when a browser origin isn't allowed
 * No-Origin callers (curl, server-to-server bots) skip check 2.
 */
export async function authorizeApiRequest(request: Request): Promise<AuthResult> {
  const header = request.headers.get("authorization") ?? "";
  const raw = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!raw.startsWith("cx_")) {
    return { ok: false, status: 401, error: "Missing or malformed bearer token" };
  }

  await ensureDb();
  const { rows } = await db.execute({
    sql: "SELECT token_id FROM api_tokens WHERE token_hash = ? AND revoked_at IS NULL",
    args: [hashToken(raw)],
  });
  if (rows.length === 0) {
    return { ok: false, status: 401, error: "Invalid or revoked token" };
  }

  const origins = await getAllowedOrigins();
  const originHeader = request.headers.get("origin");
  // Requests carrying an Origin (browsers) must match the allow-list.
  if (originHeader && !origins.includes(originHeader.replace(/\/+$/, "").toLowerCase())) {
    return {
      ok: false,
      status: 403,
      error: `Origin not allowed: ${originHeader.replace(/\/+$/, "")}`,
    };
  }

  // Best-effort usage stamp — never blocks the request.
  void db
    .execute({
      sql: `UPDATE api_tokens SET last_used_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
             WHERE token_id = ?`,
      args: [String(rows[0].token_id)],
    })
    .catch(() => undefined);

  return { ok: true, status: 200 };
}
