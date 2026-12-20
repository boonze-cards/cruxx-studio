import "server-only";

import sharp from "sharp";
import { ensureDb, logActivity, sql } from "@/lib/db";
import { sha256HexBytes } from "@/lib/hash";
import { getObject } from "@/lib/storage";

/**
 * Sends published cards to Cruxx Core (the C++ renderer), which draws the
 * cards players see. Core draws the frame and the text itself, so it gets the
 * clean working photo, never a baked tier.
 *
 * A failed send never undoes a publish: the reason is kept on the card and the
 * designer can send again.
 */

const DESIGN_VERSION = "1.0";
const TOTAL_TIMEOUT_MS = 45_000;

export interface RendererStatus {
  /** off: no renderer configured · none: this revision was never sent */
  state: "off" | "none" | "sent" | "failed";
  error: string | null;
}

/** An error whose message is safe and useful to show to the designer. */
class SendError extends Error {}

const baseUrl = () => (process.env.CRUXX_CORE_URL ?? "").replace(/\/+$/, "");
const adminKey = () => process.env.CRUXX_CORE_ADMIN_KEY ?? "";

export function rendererStatus(card: {
  rev_id?: string | null;
  renderer_rev?: string | null;
  renderer_error?: string | null;
}): RendererStatus {
  if (!baseUrl() || !adminKey()) return { state: "off", error: null };
  if (card.renderer_error) return { state: "failed", error: card.renderer_error };
  const sent = Boolean(card.rev_id) && card.renderer_rev === card.rev_id;
  return { state: sent ? "sent" : "none", error: null };
}

function variantSlug(variant: string): string {
  return variant.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "base";
}

/** Core reads only PNG and JPEG, and ignores EXIF rotation. */
async function toRendererPhoto(bytes: ArrayBuffer): Promise<Uint8Array> {
  try {
    const image = sharp(Buffer.from(bytes))
      .rotate()
      .resize({ width: 1600, height: 2400, fit: "inside", withoutEnlargement: true });
    const { hasAlpha } = await sharp(Buffer.from(bytes)).metadata();
    return await (hasAlpha ? image.png() : image.jpeg({ quality: 95 })).toBuffer();
  } catch {
    throw new SendError("The artwork could not be read as an image");
  }
}

function createCore() {
  const url = new URL(baseUrl());
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !local) {
    throw new SendError("CRUXX_CORE_URL must use https, because the admin key is sent with it");
  }
  const signal = AbortSignal.timeout(TOTAL_TIMEOUT_MS);

  return async <T>(method: string, path: string, body?: object | Uint8Array): Promise<T> => {
    let response: Response;
    try {
      response = await fetch(`${baseUrl()}/internal/v1/${path}`, {
        method,
        headers: { authorization: `Bearer ${adminKey()}` },
        body: body instanceof Uint8Array ? (body as unknown as BodyInit) : body && JSON.stringify(body),
        signal,
        redirect: "error",
        cache: "no-store",
      });
    } catch {
      throw new SendError(signal.aborted ? "The renderer took too long to answer" : "The renderer could not be reached");
    }
    const data = (await response.json().catch(() => null)) as (T & { error?: unknown }) | null;
    if (!response.ok || !data) {
      const reason = typeof data?.error === "string" ? `: ${data.error.slice(0, 200)}` : "";
      throw new SendError(`The renderer refused the card (${response.status})${reason}`);
    }
    return data;
  };
}

async function send(cardId: string): Promise<string> {
  const [card] = await sql`
    SELECT k.character_id, k.rev_id, COALESCE(k.edited_image, k.image) AS photo, c.name, r.inputs
    FROM cards k
    JOIN characters c ON c.character_id = k.character_id
    JOIN revisions r ON r.rev_id = k.rev_id
    WHERE k.card_id = ${cardId}`;
  if (!card) throw new SendError("Publish the card first");

  const inputs = (typeof card.inputs === "string" ? JSON.parse(card.inputs) : card.inputs) as {
    area: string;
    variant: string;
    image_hash?: string;
  };
  const object = card.photo ? await getObject(card.photo) : null;
  if (!object) throw new SendError("The artwork is missing from the store");
  // The photo can be edited after publishing; only the published one may go live.
  if (sha256HexBytes(new Uint8Array(object.bytes)) !== inputs.image_hash) {
    throw new SendError("The photo changed since this revision was published. Publish again to send it");
  }

  const variantId = variantSlug(inputs.variant);
  const siblings = await sql`
    SELECT r.inputs->>'variant' AS variant FROM cards k JOIN revisions r ON r.rev_id = k.rev_id
    WHERE k.character_id = ${card.character_id} AND k.card_id <> ${cardId}`;
  if (siblings.some((row) => variantSlug(row.variant ?? "") === variantId)) {
    throw new SendError(`Another published card of this character already uses the variant "${inputs.variant}"`);
  }

  const photo = await toRendererPhoto(object.bytes);
  const photoHash = sha256HexBytes(photo);
  const core = createCore();
  const ids = { character_id: card.character_id as string, variant_id: variantId };
  const query = new URLSearchParams(ids);

  await core("POST", "characters", { character_id: ids.character_id, title: card.name, subtitle: inputs.area });
  await core("POST", "variants", { ...ids, design_version: DESIGN_VERSION });
  const { snapshots } = await core<{ snapshots: { photo_hash: string }[] }>("GET", `variants/snapshots?${query}`);
  const { snapshot_id } = await core<{ snapshot_id: string }>("PUT", `variants/photo?${query}`, photo);
  // Core applies settings on top of the variant's current snapshot, and a new
  // photo only becomes current by itself on a brand new variant. Without this
  // step a changed photo would be dropped and the old one would stay live.
  if (snapshots.some((snapshot) => snapshot.photo_hash !== photoHash)) {
    await core("POST", "variants/publish", { snapshot_id });
  }
  await core("POST", "variants/settings", {
    ...ids,
    publish: true,
    settings: { title: String(card.name).toUpperCase(), subtitle: inputs.area.toUpperCase() },
  });
  return card.rev_id as string;
}

/** Send a card's published revision to the renderer. Never throws. */
export async function sendToRenderer(cardId: string): Promise<RendererStatus> {
  if (rendererStatus({}).state === "off") return { state: "off", error: null };
  try {
    await ensureDb();
    // One send per character at a time, so two publishes cannot mix their steps.
    const revId = await sql.begin(async (tx) => {
      const [lock] = await tx`
        SELECT pg_try_advisory_xact_lock(hashtextextended('renderer:' || character_id, 0)) AS ok
        FROM cards WHERE card_id = ${cardId}`;
      if (!lock) throw new SendError("Card not found");
      if (!lock.ok) throw new SendError("This character is already being sent. Try again in a moment");
      return send(cardId);
    });
    await sql`
      UPDATE cards SET renderer_rev = ${revId}, renderer_error = NULL
      WHERE card_id = ${cardId} AND rev_id = ${revId}`;
    await logActivity("renderer.sent", cardId, { rev_id: revId });
    return { state: "sent", error: null };
  } catch (error) {
    const message = error instanceof SendError ? error.message : "Sending to the renderer failed";
    if (!(error instanceof SendError)) console.error("[renderer] send failed:", error);
    await sql`UPDATE cards SET renderer_error = ${message} WHERE card_id = ${cardId}`
      .catch((e: unknown) => console.error("[renderer] could not save the error:", e));
    await logActivity("renderer.failed", cardId, { error: message });
    return { state: "failed", error: message };
  }
}
