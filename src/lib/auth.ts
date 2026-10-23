import "server-only";

import { SESSION_TTL_MS } from "@/config/auth";

/**
 * Stateless HMAC-signed session tokens, built on Web Crypto so the module
 * works in both the Node runtime (route handlers) and the edge runtime
 * (proxy.ts).
 */

export const SESSION_COOKIE = "studio_session";

/** HMAC key from the environment; no fallback, so a missing secret can't
 * silently sign sessions with a key anyone can read in the repo. */
const AUTH_SECRET = process.env.AUTH_SECRET ?? "";

/** Sessions need a real secret: 32+ characters. */
export function authConfigured(): boolean {
  return AUTH_SECRET.length >= 32;
}

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmac(payload: string): Promise<string> {
  if (!authConfigured()) throw new Error("AUTH_SECRET is not set (32+ characters)");
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(AUTH_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return toBase64Url(new Uint8Array(signature));
}

interface SessionPayload {
  u: string;
  exp: number;
}

export async function createSessionToken(username: string): Promise<string> {
  const payload: SessionPayload = {
    u: username,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = toBase64Url(encoder.encode(JSON.stringify(payload)));
  return `${encoded}.${await hmac(encoded)}`;
}

export async function verifySessionToken(
  token: string | undefined | null
): Promise<string | null> {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;

  const payload = token.slice(0, dot);
  const signature = token.slice(dot + 1);

  let expected: string;
  try {
    expected = await hmac(payload);
  } catch {
    return null;
  }
  if (expected.length !== signature.length || expected !== signature) return null;

  try {
    const decoded = JSON.parse(
      new TextDecoder().decode(fromBase64Url(payload))
    ) as SessionPayload;
    if (typeof decoded.exp !== "number" || decoded.exp < Date.now()) return null;
    return typeof decoded.u === "string" ? decoded.u : null;
  } catch {
    return null;
  }
}
