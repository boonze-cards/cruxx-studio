import { createHash } from "node:crypto";

/** shared sha256 helpers (server routes). */
export function sha256HexBytes(bytes: Uint8Array | ArrayBuffer): string {
  return createHash("sha256").update(bytes as NodeJS.ArrayBufferView).digest("hex");
}

export function sha256Text(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/**
 * Deterministic JSON: recursively sorts object keys (JCS-lite). Unlike
 * JSON.stringify(v, keyArray) which wrongly applies the whitelist at every
 * depth, this keeps nested data intact.
 */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalize(v)}`).join(",")}}`;
}
