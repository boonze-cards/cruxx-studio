import { createHash } from "node:crypto";

/** shared sha256 helpers (server routes). */
export function sha256HexBytes(bytes: Uint8Array | ArrayBuffer): string {
  return createHash("sha256").update(bytes as NodeJS.ArrayBufferView).digest("hex");
}

export function sha256Text(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
