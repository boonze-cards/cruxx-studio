import { createHash, randomBytes } from "node:crypto";
import { sql, ensureDb } from "@/lib/db";

/**
 * Public creation API guard — strictly token + origin.
 * Tokens minted in the portal, stored as SHA-256 hashes, presented as
 * `Authorization: Bearer cx_…`. Browser callers are additionally constrained
 * by the origin allow-list; server-to-server callers pass on token alone.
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

export async function issueToken(name: string): Promise<{
  record: ApiTokenRecord;
  token: string;
}> {
  await ensureDb();
  const secret = randomBytes(32).toString("base64url");
  const token = `cx_${secret}`;
  const tokenId = `t_${randomBytes(8).toString("hex")}`;
  const prefix = token.slice(0, 11);
  await sql`
    INSERT INTO api_tokens (token_id, name, token_hash, token_prefix)
    VALUES (${tokenId}, ${name.slice(0, 80) || "bot"}, ${hashToken(token)}, ${prefix})`;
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
  const rows = await sql`
    UPDATE api_tokens SET revoked_at = now()
    WHERE token_id = ${tokenId} AND revoked_at IS NULL
    RETURNING token_id`;
  return rows.length > 0;
}

export async function listTokens(): Promise<ApiTokenRecord[]> {
  await ensureDb();
  const rows = await sql`
    SELECT token_id, name, token_prefix,
           created_at, last_used_at, revoked_at
    FROM api_tokens ORDER BY created_at DESC`;
  return rows.map((r) => ({
    token_id: r.token_id,
    name: r.name,
    token_prefix: r.token_prefix,
    created_at: r.created_at.toISOString(),
    last_used_at: r.last_used_at ? r.last_used_at.toISOString() : null,
    revoked_at: r.revoked_at ? r.revoked_at.toISOString() : null,
  }));
}

export async function getAllowedOrigins(): Promise<string[]> {
  await ensureDb();
  const rows = await sql`
    SELECT value FROM settings WHERE key = ${SETTINGS_ORIGINS_KEY}`;
  if (rows.length === 0) return [];
  const parsed = rows[0].value as unknown;
  return Array.isArray(parsed) ? parsed.map(String) : [];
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
  const value = JSON.stringify(clean);
  await sql`
    INSERT INTO settings (key, value) VALUES (${SETTINGS_ORIGINS_KEY}, ${value}::jsonb)
    ON CONFLICT (key) DO UPDATE SET
      value = excluded.value, updated_at = now()`;
}

export interface AuthResult {
  ok: boolean;
  status: number;
  error?: string;
}

export async function authorizeApiRequest(request: Request): Promise<AuthResult> {
  const header = request.headers.get("authorization") ?? "";
  const raw = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!raw.startsWith("cx_")) {
    return { ok: false, status: 401, error: "Missing or malformed bearer token" };
  }

  await ensureDb();
  const rows = await sql`
    SELECT token_id FROM api_tokens
    WHERE token_hash = ${hashToken(raw)} AND revoked_at IS NULL`;
  if (rows.length === 0) {
    return { ok: false, status: 401, error: "Invalid or revoked token" };
  }

  const origins = await getAllowedOrigins();
  const originHeader = request.headers.get("origin");
  if (
    originHeader &&
    !origins.includes(originHeader.replace(/\/+$/, "").toLowerCase())
  ) {
    return {
      ok: false,
      status: 403,
      error: `Origin not allowed: ${originHeader.replace(/\/+$/, "")}`,
    };
  }

  void sql`
    UPDATE api_tokens SET last_used_at = now()
    WHERE token_id = ${rows[0].token_id}`.catch(() => undefined);

  return { ok: true, status: 200 };
}
