import { AwsClient } from "aws4fetch";

/**
 * Object storage — every artifact lives in a single S3-flat bucket behind
 * plain SigV4 (RustFS on the render/storage box today; any S3-compatible
 * origin later). Keys are immutable by doctrine:
 *
 *   art/<card_id>.<stamp>.<ext>       — designer full-bleed artwork (raw)
 *   cards/<rev_id>/<Edition>.png      — baked published artifacts (write-once)
 */

const endpoint = (
  process.env.STORAGE_ENDPOINT ?? "http://127.0.0.1:9000"
).replace(/\/+$/, "");
const bucket = process.env.STORAGE_BUCKET ?? "cruxx-cards";

let client: AwsClient | null = null;

function s3(): AwsClient {
  client ??= new AwsClient({
    accessKeyId: process.env.STORAGE_ACCESS_KEY ?? "",
    secretAccessKey: process.env.STORAGE_SECRET_KEY ?? "",
    region: "us-east-1",
    service: "s3",
  });
  return client;
}

function url(key: string): string {
  return `${endpoint}/${bucket}/${key}`;
}

export async function putObject(
  key: string,
  bytes: ArrayBuffer | Uint8Array,
  contentType = "application/octet-stream"
): Promise<void> {
  const body = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const uploadBody = body as unknown as BodyInit;
  const res = await s3().fetch(url(key), {
    method: "PUT",
    body: uploadBody,
    headers: {
      "content-type": contentType,
      "content-length": String(body.byteLength),
    },
  });
  if (!res.ok) {
    throw new Error(`object store PUT ${key} failed: ${res.status}`);
  }
}

export async function getObject(
  key: string
): Promise<{ bytes: ArrayBuffer; mime: string } | null> {
  const res = await s3().fetch(url(key), { method: "GET" });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`object store GET ${key} failed: ${res.status}`);
  }
  return {
    bytes: await res.arrayBuffer(),
    mime: res.headers.get("content-type") ?? "application/octet-stream",
  };
}

export async function objectExists(key: string): Promise<boolean> {
  try {
    const res = await s3().fetch(url(key), { method: "HEAD" });
    return res.ok;
  } catch {
    return false;
  }
}

export interface ObjectSummary {
  key: string;
  size: number;
  modified: string;
}

/** XML un-escape for the handful of entities S3 list output uses. */
function decodeEntities(raw: string): string {
  return raw
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * ListObjectsV2 — folder-style listing for the Asset Directory explorer.
 * With the default delimiter "/" this returns one directory level:
 * subfolders as prefixes + the plain objects at this level.
 */
export async function listObjects(
  prefix = "",
  delimiter = "/"
): Promise<{ prefixes: string[]; objects: ObjectSummary[]; truncated: boolean }> {
  const list = await s3().fetch(
    `${endpoint}/${bucket}?list-type=2&delimiter=${encodeURIComponent(delimiter)}&prefix=${encodeURIComponent(prefix)}`
  );
  if (!list.ok) {
    throw new Error(`object store LIST failed: ${list.status}`);
  }
  const xml = await list.text();
  const prefixes = [...xml.matchAll(/<CommonPrefixes>([\s\S]*?)<\/CommonPrefixes>/g)]
    .map((m) => decodeEntities(m[1].match(/<Prefix>([\s\S]*?)<\/Prefix>/)?.[1] ?? ""))
    .filter(Boolean);
  const objects = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)]
    .map((m) => ({
      key: decodeEntities(m[1].match(/<Key>([\s\S]*?)<\/Key>/)?.[1] ?? ""),
      size: Number(m[1].match(/<Size>(\d+)<\/Size>/)?.[1] ?? 0),
      modified: m[1].match(/<LastModified>([^<]+)<\/LastModified>/)?.[1] ?? "",
    }))
    .filter((o) => o.key);
  return { prefixes, objects, truncated: xml.includes("<IsTruncated>true</IsTruncated>") };
}

export async function deleteObject(key: string): Promise<void> {
  const res = await s3().fetch(url(key), { method: "DELETE" });
  if (!res.ok && res.status !== 404) {
    throw new Error(`object store DELETE ${key} failed: ${res.status}`);
  }
}
