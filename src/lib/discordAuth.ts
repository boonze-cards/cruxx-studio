import "server-only";

import { randomBytes } from "node:crypto";
import { db, ensureDb } from "@/lib/db";

/**
 * Discord-webhook login gate (Option A — approval links).
 *
 * Flow:
 *   1. User presses "Authorize with Discord" on the login page.
 *   2. Studio creates a pending login request (one-time token, 3 min TTL)
 *      and posts a message into the configured webhook channel with
 *      [Authorize] / [Deny] links pointing at the studio's APPROVE endpoint.
 *      (Webhooks cannot carry interactive buttons — links are the safe way.)
 *   3. The admin clicks the link in Discord → status flips to approved/denied.
 *   4. The login page polls the request; when approved it claims the request
 *      (one-time) and receives the real session cookie.
 *
 * Security properties: approval links are single-use, short-lived, held in a
 * private channel; tokened URLs never carry a session, they only flip state.
 */

const LOGIN_TTL_MS = 3 * 60 * 1000;

interface LoginRequestRow {
  token: string;
  status: "pending" | "approved" | "denied" | "claimed";
  code: string;
  expires_at: number;
  ip: string | null;
  ua: string | null;
  message_id: string | null;
}

/** Webhook URL from env — trailing /slack style suffix is stripped. */
export function getWebhookUrl(): string | null {
  const raw = (process.env.DISCORD_WEBHOOK_URL ?? "").trim();
  if (!raw) return null;
  return raw.replace(/\/slack\/?$/, "");
}

/** Absolute origin for the links embedded into the Discord message. */
export function publicOrigin(request: Request): string {
  const configured = (process.env.STUDIO_PUBLIC_URL ?? "").trim();
  if (configured) return configured.replace(/\/+$/, "");
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host;
  return `${proto}://${host}`;
}

export async function createLoginRequest(ip: string | null, ua: string | null): Promise<{
  token: string;
  code: string;
  expiresAt: number;
}> {
  await ensureDb();
  await purgeExpired();

  const token = randomBytes(24).toString("base64url"); // ~192 bits, URL-safe
  const code = randomBytes(6).toString("hex").toUpperCase(); // human hint only
  const expiresAt = Date.now() + LOGIN_TTL_MS;

  await db.execute({
    sql: `INSERT INTO login_requests (token, status, code, expires_at, ip, ua)
          VALUES (?, 'pending', ?, ?, ?, ?)`,
    args: [token, code, expiresAt, ip, ua],
  });

  return { token, code, expiresAt };
}

export async function getLoginRequest(token: string): Promise<LoginRequestRow | null> {
  await ensureDb();
  const result = await db.execute({
    sql: "SELECT token, status, code, expires_at, ip, ua, message_id FROM login_requests WHERE token = ?",
    args: [token],
  });
  const row = result.rows[0];
  if (!row) return null;
  return {
    token: String(row.token),
    status: String(row.status) as LoginRequestRow["status"],
    code: String(row.code),
    expires_at: Number(row.expires_at),
    ip: (row.ip as string | null) ?? null,
    ua: (row.ua as string | null) ?? null,
    message_id: (row.message_id as string | null) ?? null,
  };
}

/** Flips pending → approved/denied. Returns false when already decided/expired. */
export async function decideLoginRequest(
  token: string,
  decision: "approved" | "denied"
): Promise<boolean> {
  await ensureDb();
  const result = await db.execute({
    sql: `UPDATE login_requests
             SET status = ?, message_id = message_id
           WHERE token = ? AND status = 'pending' AND expires_at > ?`,
    args: [decision, token, Date.now()],
  });
  return result.rowsAffected > 0;
}

/** Consumes an approved request exactly once, issuing the session. */
export async function claimLoginRequest(token: string): Promise<
  { ok: true; code: string } | { ok: false; reason: "missing" | "not-approved" | "expired" | "claimed" }
> {
  await ensureDb();
  const existing = await getLoginRequest(token);
  if (!existing) return { ok: false, reason: "missing" };
  if (existing.status === "claimed") return { ok: false, reason: "claimed" };
  if (existing.status !== "approved" || existing.expires_at <= Date.now()) {
    return { ok: false, reason: "not-approved" };
  }

  const result = await db.execute({
    sql: "UPDATE login_requests SET status = 'claimed' WHERE token = ? AND status = 'approved'",
    args: [token],
  });
  if (result.rowsAffected === 0) return { ok: false, reason: "claimed" };
  return { ok: true, code: existing.code };
}

async function purgeExpired(): Promise<void> {
  // Keep rows ~7 min past expiry so a late-clicked tab sees a precise result
  // (expired / already used) instead of silently vanishing.
  await db.execute({
    sql: "DELETE FROM login_requests WHERE expires_at < ?",
    args: [Date.now() - 7 * 60 * 1000],
  });
}

/** Posts the request card into the channel and stores the message id. */
export async function fireWebhook(opts: {
  token: string;
  code: string;
  ip: string | null;
  ua: string | null;
  approveUrl: string;
  denyUrl: string;
  origin: string;
}): Promise<{ ok: boolean; error?: string }> {
  const url = getWebhookUrl();
  if (!url) return { ok: false, error: "DISCORD_WEBHOOK_URL is not configured on the server" };

  const shortest = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

  try {
    const response = await fetch(`${url}?wait=true`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "Cruxx Studio",
        embeds: [
          {
            title: "🔐 Studio access request",
            description: [
              `**Code:** \`${opts.code}\``,
              `**Expires:** <t:${Math.floor(Date.now() / 1000) + LOGIN_TTL_MS / 1000}:R>`,
              `**IP:** ${opts.ip ? shortest(opts.ip, 45) : "unknown"}`,
              `**Device:** ${opts.ua ? shortest(opts.ua, 90) : "unknown"}`,
              "",
              `[✅ Authorize](${opts.approveUrl})  ·  [❌ Deny](${opts.denyUrl})`,
              "",
              `-# Approve links are one-time-use and expire with the request. Close this tab after clicking.`,
            ].join("\n"),
            color: 0x1c1f2a,
            footer: { text: opts.origin },
          },
        ],
      }),
    });
    if (!response.ok) {
      return {
        ok: false,
        error: `Discord webhook responded ${response.status} — check the webhook URL`,
      };
    }
    const body = (await response.json().catch(() => null)) as { id?: string } | null;
    if (body?.id) {
      await db.execute({
        sql: "UPDATE login_requests SET message_id = ? WHERE token = ?",
        args: [String(body.id), opts.token],
      });
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

/** Edits the original channel message after a decision (best-effort). */
export async function editWebhookMessage(
  messageId: string,
  text: string
): Promise<void> {
  const url = getWebhookUrl();
  if (!url || !messageId) return;
  try {
    await fetch(`${url}/messages/${messageId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embeds: [
          {
            title: text,
            description: "This request was processed — no further action on this message.",
            color: 0x565b6b,
          },
        ],
        content: "",
        attachments: [],
      }),
    });
  } catch {
    /* fire-and-forget */
  }
}
