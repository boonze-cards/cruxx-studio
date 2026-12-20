"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Input } from "@heroui/react";
import { useToast } from "@/components/toast";
import { RendererStatus } from "@/components/renderer-status";
import type { RendererStatus as RendererState } from "@/lib/renderer";
import { SimpleSelect } from "@/components/simple-select";
import { AREA_OPTIONS } from "@/lib/areas";
import { EDITIONS } from "@/lib/editions";
import { CARD_WIDTH, CARD_HEIGHT, barOverlaySvg } from "@/lib/cardSvg";
import { bakeEdition, sha256Hex } from "@/lib/bake";
import { shrinkPhoto } from "@/lib/shrinkPhoto";

/**
 * One card panel, shared by the Board roster and the Character view.
 * `detailed` adds the full info block + revision history + destructive ops.
 */

export interface CardData {
  card_id: string;
  character_id: string;
  area: string;
  variant: string;
  edition: string;
  image: string | null;
  status: "draft" | "published";
  rev_id: string | null;
  image_hash: string | null;
  edited_image: string | null;
  edit_hash: string | null;
  renderer?: RendererState;
  created_at?: string;
  updated_at?: string;
  revisions?: RevisionRow[];
}

export interface RevisionRow {
  rev_id: string;
  card_id?: string;
  schema_version?: number;
  tiers: string[];
  variants?: Record<string, string>;
  engine?: string | null;
  image_hash?: string | null;
  edited?: boolean;
  created_at: string;
}

export function artUrl(cardId: string): string {
  return `/api/cards/${cardId}/image`;
}

/** bake source: the Studio's working image when present, raw art otherwise */
export function workingArtUrl(card: CardData): string {
  return card.edited_image
    ? `${artUrl(card.card_id)}?edited=1&v=${card.edit_hash ?? ""}`
    : `${artUrl(card.card_id)}?v=${card.image_hash ?? ""}`;
}

function barPreviewDataUri(area: string, variant: string, edition: string, accent: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    barOverlaySvg({ area, variant, edition, accent })
  )}`;
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
      <span className="px-0.5">{label}</span>
      {children}
    </label>
  );
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("blob read failed"));
    reader.readAsDataURL(blob);
  });
}

export function CardTile({
  card,
  onChanged,
  initWithName,
  detailed = false,
}: {
  card: CardData;
  onChanged: (changedCardId?: string) => void;
  /** name shown in Delete confirms ("Neon variant of Dua Lipa") */
  initWithName?: string;
  detailed?: boolean;
}) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(card);
  const [revisions, setRevisions] = useState<RevisionRow[] | null>(
    card.revisions ?? null
  );
  const [showInfo, setShowInfo] = useState(false);

  useEffect(() => {
    setDraft(card);
  }, [card]);

  const isDraft = draft.status === "draft";
  const editionMeta = EDITIONS.find((e) => e.id === draft.edition) ?? EDITIONS[0];

  async function refreshRevisions() {
    const res = await fetch(`/api/cards/${draft.card_id}/revisions`, { cache: "no-store" });
    if (!res.ok) {
      toast.error("History unavailable");
      return;
    }
    const data = (await res.json()) as { revisions: RevisionRow[] };
    setRevisions(data.revisions);
  }

  async function patch(fields: Record<string, string>) {
    setBusy(true);
    try {
      const res = await fetch(`/api/cards/${draft.card_id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(fields),
      });
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({ error: "Update failed" }));
        toast.error(error);
        return;
      }
      setRevisions(null);
      onChanged(draft.card_id);
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    setBusy(true);
    try {
      const form = new FormData();
      form.append("image", await shrinkPhoto(file));
      const res = await fetch(`/api/cards/${draft.card_id}/upload`, {
        method: "POST",
        body: form,
      });
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({ error: "Upload failed" }));
        toast.error(error);
        return;
      }
      toast.success("Artwork uploaded");
      setRevisions(null);
      onChanged(draft.card_id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function publish(force: boolean) {
    setBusy(true);
    try {
      const working = workingArtUrl(draft);
      const artRes = await fetch(working);
      if (!artRes.ok) {
        toast.error("Artwork missing from store");
        return;
      }
      const imageHash = await sha256Hex(await artRes.arrayBuffer());

      // one publish ⇢ ALL four card types
      const publishId = crypto.randomUUID();
      const cacheFree = `${working}&t=${Date.now()}`;
      for (const edition of EDITIONS) {
        const blob = await bakeEdition(
          cacheFree,
          { area: draft.area, variant: draft.variant },
          { label: edition.label, accent: edition.accent }
        );
        const dataUrl = await blobToDataUrl(blob);
        const res = await fetch(`/api/cards/${draft.card_id}/publish`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            publish_id: publishId,
            tier: edition.id,
            dataUrl,
            image_hash: imageHash,
          }),
        });
        if (!res.ok) {
          const { error } = await res.json().catch(() => ({ error: "Upload failed" }));
          toast.error(`Baking ${edition.label}: ${error ?? "upload failed"}`);
          return;
        }
      }

      const res = await fetch(`/api/cards/${draft.card_id}/publish/finalize`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          publish_id: publishId,
          image_hash: imageHash,
          edit_hash: draft.edit_hash ?? undefined,
          force,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Publish failed");
        return;
      }
      toast.success(
        force ? `Overwritten — ${data.rev_id}` : `Published ${data.rev_id} (all 4 types)`
      );
      if (data.renderer?.state === "failed") toast.error(`Published, but not sent to the bot: ${data.renderer.error}`);
      setRevisions(null);
      onChanged(draft.card_id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Publish failed");
    } finally {
      setBusy(false);
    }
  }

  async function reopen() {
    setBusy(true);
    try {
      const res = await fetch(`/api/cards/${draft.card_id}/reopen`, { method: "POST" });
      if (!res.ok) {
        toast.error("Reopen failed");
        return;
      }
      toast.success("Card reopened for editing");
      setRevisions(null);
      onChanged(draft.card_id);
    } finally {
      setBusy(false);
    }
  }

  async function clearWorkingImage() {
    if (!window.confirm("Clear the saved working image? The card bakes from raw artwork again.")) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/cards/${draft.card_id}/edited-art`, { method: "DELETE" });
      if (!res.ok) {
        toast.error("Clear failed");
        return;
      }
      toast.success("Working image cleared — back to raw art");
      onChanged(draft.card_id);
    } finally {
      setBusy(false);
    }
  }

  async function deleteCard(force: boolean) {
    const what = `${draft.variant} variant${initWithName ? ` of ${initWithName}` : ""}`;
    if (
      !window.confirm(
        force
          ? `HARD DELETE ${what}?\n\nRemoves the published card, ALL its revisions and ALL baked artifacts. Nothing is recoverable.`
          : `Delete the DRAFT ${what}? Its working image is removed too.`
      )
    ) {
      return;
    }
    if (force && !window.confirm("Final check: delete with all history and artifacts?")) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/cards/${draft.card_id}${force ? "?force=1" : ""}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({ error: "Delete failed" }));
        toast.error(error);
        return;
      }
      toast.success(force ? "Card, revisions and artifacts deleted" : "Draft deleted");
      onChanged(draft.card_id);
    } finally {
      setBusy(false);
    }
  }

  const hasWorking = Boolean(draft.edited_image);

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card/70 p-4">
      <div className="flex gap-5">
        {/* preview (raw art + bar — exact bake preview for neutral bakes) */}
        <div
          className="relative w-[150px] shrink-0 overflow-hidden rounded-xl border border-border bg-muted/40"
          style={{ aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}` }}
        >
          {draft.image ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`${workingArtUrl(draft)}${detailed ? "" : ""}`}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
              />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={barPreviewDataUri(draft.area, draft.variant, editionMeta.label, editionMeta.accent)}
                alt=""
                className="absolute inset-0 h-full w-full"
              />
            </>
          ) : (
            <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground">
              no artwork
            </div>
          )}
        </div>

        {/* body */}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span
              className={`rounded-full px-2 py-0.5 font-bold ${
                draft.status === "published"
                  ? "bg-emerald-500/15 text-emerald-400"
                  : "bg-amber-500/15 text-amber-400"
              }`}
            >
              {draft.status}
            </span>
            {draft.rev_id && (
              <code className="truncate text-muted-foreground">{draft.rev_id}</code>
            )}
            {hasWorking && (
              <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-400">
                working image saved
              </span>
            )}
          </div>

          <RendererStatus cardId={draft.card_id} revId={draft.rev_id} renderer={draft.renderer}
            disabled={busy} onChanged={() => onChanged(draft.card_id)} />

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Field label="Area">
              <SimpleSelect
                label="Area"
                value={draft.area}
                options={AREA_OPTIONS}
                disabled={!isDraft || busy}
                onChange={(area) => void patch({ area })}
                className="w-full"
              />
            </Field>

            <Field label="Variant">
              <Input
                aria-label="Variant"
                value={draft.variant}
                disabled={!isDraft || busy}
                onBlur={(e) => {
                  const variant = e.target.value.trim() || "Base";
                  if (variant !== draft.variant) void patch({ variant });
                }}
                onChange={(e) => setDraft((d) => ({ ...d, variant: e.target.value }))}
              />
            </Field>

            <Field label="Edition">
              <SimpleSelect
                label="Edition"
                value={draft.edition}
                options={EDITIONS.map((e) => e.id)}
                disabled={!isDraft || busy}
                onChange={(edition) => void patch({ edition })}
                className="w-full"
              />
            </Field>
          </div>

          <div className="mt-auto flex flex-wrap items-center gap-2">
            <a
              href={`/studio/${draft.card_id}`}
              className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Studio ↗
            </a>
            {draft.status === "published" && (
              <Button size="sm" variant="danger-soft" isDisabled={busy} onPress={() => void reopen()}>
                Reopen
              </Button>
            )}
            {isDraft && !draft.image && (
              <Button size="sm" variant="outline" isDisabled={busy}
                onPress={() => fileRef.current?.click()}>
                Upload art
              </Button>
            )}
            {isDraft && draft.image && (
              <Button size="sm" variant="primary" isDisabled={busy}
                onPress={() => void publish(false)}>
                {draft.rev_id ? "Publish · all 4 types" : "Publish"}
              </Button>
            )}
            {isDraft && draft.rev_id && (
              <Button size="sm" variant="danger" isDisabled={busy}
                onPress={() => void publish(true)}>
                Hard overwrite
              </Button>
            )}
            {hasWorking && isDraft && (
              <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => void clearWorkingImage()}>
                Clear working image
              </Button>
            )}
            {isDraft && !draft.rev_id && (
              <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => void deleteCard(false)}>
                Delete draft
              </Button>
            )}
            {draft.rev_id && detailed && (
              <Button size="sm" variant="danger" isDisabled={busy}
                onPress={() => void deleteCard(true)}>
                Delete card
              </Button>
            )}
            {detailed && (
              <Button size="sm" variant="ghost" isDisabled={busy}
                onPress={() => setShowInfo((v) => !v)}>
                {showInfo ? "Hide info" : "Info"}
              </Button>
            )}
            {detailed && (
              <Button size="sm" variant="ghost" isDisabled={busy}
                onPress={() => {
                  if (!revisions) void refreshRevisions();
                }}>
                {revisions ? "Refresh history" : "Load history"}
              </Button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file);
                e.target.value = "";
              }}
            />
          </div>

          {/* detailed info block */}
          {detailed && showInfo && (
            <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1 rounded-xl border border-border bg-muted/20 p-3 text-[11px]">
              <dt className="text-muted-foreground/70">Card id</dt>
              <dd><code>{draft.card_id}</code></dd>
              <dt className="text-muted-foreground/70">Bake source</dt>
              <dd>
                {hasWorking ? "working image (edited)" : "raw artwork"}
              </dd>
              <dt className="text-muted-foreground/70">Raw art key</dt>
              <dd><code>{draft.image ?? "—"}</code></dd>
              <dt className="text-muted-foreground/70">Raw art hash</dt>
              <dd><code className="break-all">{draft.image_hash ?? "—"}</code></dd>
              <dt className="text-muted-foreground/70">Working image</dt>
              <dd><code>{draft.edited_image ?? "—"}</code></dd>
              <dt className="text-muted-foreground/70">Edit hash</dt>
              <dd><code className="break-all">{draft.edit_hash ?? "—"}</code></dd>
              <dt className="text-muted-foreground/70">Created</dt>
              <dd>{draft.created_at ? new Date(draft.created_at).toLocaleString() : "—"}</dd>
              <dt className="text-muted-foreground/70">Updated</dt>
              <dd>{draft.updated_at ? new Date(draft.updated_at).toLocaleString() : "—"}</dd>
            </dl>
          )}
        </div>
      </div>

      {/* revision history (detailed mode) */}
      {detailed && revisions !== null && (
        <div className="rounded-xl border border-border bg-muted/20 p-3">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
            Revisions — {draft.variant} variant, baked per type
          </p>
          {revisions.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">No revisions.</p>
          ) : (
            <div className="space-y-2">
              {revisions.map((rev) => (
                <div
                  key={rev.rev_id}
                  className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border-border/60 border-b py-2 last:border-0 ${
                    rev.rev_id === draft.rev_id ? "bg-emerald-500/5" : ""
                  }`}
                >
                  <code className="text-xs font-semibold">{rev.rev_id}</code>
                  {rev.rev_id === draft.rev_id && (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-400">
                      current
                    </span>
                  )}
                  <span className="text-[10px] text-muted-foreground">
                    {new Date(rev.created_at).toLocaleString()}
                  </span>
                  <span className="max-w-[180px] truncate text-[9px] text-muted-foreground/60" title={rev.engine ?? ""}>
                    {rev.engine ?? "unknown engine"}
                  </span>
                  <span className="text-[9px] text-muted-foreground/50">
                    {rev.edited ? "edited bake" : "raw bake"}
                  </span>
                  <div className="ml-auto flex gap-1">
                    {rev.tiers.map((tier) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <a
                        key={tier}
                        href={`/api/cards/${draft.card_id}/revisions/${rev.rev_id}/${tier}`}
                        target="_blank"
                        rel="noopener"
                        title={`Open full-size ${rev.rev_id} · ${tier}`}
                      >
                        <img
                          src={`/api/cards/${draft.card_id}/revisions/${rev.rev_id}/${tier}`}
                          alt={tier}
                          title={`${rev.rev_id} · ${tier}`}
                          className="h-10 w-[28px] rounded border border-border bg-muted object-cover"
                        />
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
