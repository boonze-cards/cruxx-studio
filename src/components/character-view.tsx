"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Button, Input } from "@heroui/react";
import { useToast, ToastProvider } from "@/components/toast";
import { RendererStatus } from "@/components/renderer-status";
import type { RendererStatus as RendererState } from "@/lib/renderer";
import { SimpleSelect } from "@/components/simple-select";
import { AREA_OPTIONS } from "@/lib/areas";
import { EDITIONS } from "@/lib/editions";
import { CARD_WIDTH, CARD_HEIGHT, barOverlaySvg } from "@/lib/cardSvg";
import { bakeEdition, sha256Hex } from "@/lib/bake";
import { shrinkPhoto } from "@/lib/shrinkPhoto";

/**
 * Character folio — two-pane workspace.
 *   LEFT (main): totals, operations, and the full revision history of the
 *                selected variant card.
 *   RIGHT (rail): large live preview of the selected card, its storage info
 *                beneath it, general info editing, and the danger zone.
 */

interface Revision {
  rev_id: string;
  card_id: string;
  schema_version: number;
  tiers: string[];
  variants: Record<string, string>;
  engine: string | null;
  image_hash: string | null;
  edited: boolean;
  created_at: string;
}

interface CardMeta {
  card_id: string;
  character_id: string;
  area: string;
  variant: string;
  edition: string;
  image: string | null;
  image_hash: string | null;
  edited_image: string | null;
  edit_hash: string | null;
  renderer?: RendererState;
  status: "draft" | "published";
  rev_id: string | null;
  created_at: string;
  updated_at: string;
  revisions: Revision[];
}

interface Dossier {
  character: { character_id: string; name: string; area: string; created_at: string };
  cards: CardMeta[];
  totals: { variants: number; published: number; revisions: number; artifacts: number };
}

export function CharacterViewClient() {
  return (
    <ToastProvider>
      <Suspense
        fallback={
          <div className="flex h-dvh items-center justify-center text-sm text-muted-foreground">
            Loading folio…
          </div>
        }
      >
        <Folio />
      </Suspense>
    </ToastProvider>
  );
}

function barPreview(area: string, variant: string, edition: string): string {
  const meta = EDITIONS.find((e) => e.id === edition) ?? EDITIONS[0];
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    barOverlaySvg({ area, variant, edition: meta.label, accent: meta.accent })
  )}`;
}

function timeAgo(iso: string): string {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("blob read failed"));
    reader.readAsDataURL(blob);
  });
}

function Folio() {
  const toast = useToast();
  const params = useParams<{ character_id: string }>();
  const characterId = params.character_id;

  const [data, setData] = useState<Dossier | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fileRef, setFileRef] = useState<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/characters/${characterId}`, { cache: "no-store" });
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      if (!res.ok) return;
      const payload = (await res.json()) as Dossier;
      setData(payload);
      setSelectedId((prev) =>
        prev && payload.cards.some((k) => k.card_id === prev)
          ? prev
          : payload.cards[0]?.card_id ?? null
      );
    } finally {
      setLoading(false);
    }
  }, [characterId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (notFound) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-3">
        <p className="text-sm text-muted-foreground">No character with this id.</p>
        <Link href="/registry" className="text-xs underline">
          ← back to the registry
        </Link>
      </div>
    );
  }
  if (loading || !data) {
    return (
      <div className="flex h-dvh items-center justify-center text-sm text-muted-foreground">
        Loading folio…
      </div>
    );
  }

  const card = data.cards.find((k) => k.card_id === selectedId) ?? data.cards[0] ?? null;
  const isDraft = card?.status === "draft";
  const hasWorking = Boolean(card?.edited_image);

  /* ── operations ─────────────────────────────────────────────── */

  async function uploadArt(file: File) {
    if (!card) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("image", await shrinkPhoto(file));
      const res = await fetch(`/api/cards/${card.card_id}/upload`, { method: "POST", body: form });
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({ error: "Upload failed" }));
        toast.error(error);
        return;
      }
      toast.success("Artwork uploaded");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function publish(force: boolean) {
    if (!card) return;
    setBusy(true);
    try {
      const working = card.edited_image
        ? `/api/cards/${card.card_id}/image?edited=1&v=${card.edit_hash ?? ""}`
        : `/api/cards/${card.card_id}/image?v=${card.image_hash ?? ""}`;
      const artRes = await fetch(`${working}&t=${Date.now()}`);
      if (!artRes.ok) {
        toast.error("Artwork missing from store");
        return;
      }
      const imageHash = await sha256Hex(await artRes.arrayBuffer());
      const publishId = crypto.randomUUID();
      for (const edition of EDITIONS) {
        const blob = await bakeEdition(
          `${working}&t=${Date.now()}`,
          { area: card.area, variant: card.variant },
          { label: edition.label, accent: edition.accent }
        );
        const dataUrl = await blobToDataUrl(blob);
        const res = await fetch(`/api/cards/${card.card_id}/publish`, {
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
      const finalRes = await fetch(`/api/cards/${card.card_id}/publish/finalize`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          publish_id: publishId,
          image_hash: imageHash,
          edit_hash: card.edit_hash ?? undefined,
          force,
        }),
      });
      const payload = await finalRes.json().catch(() => ({}));
      if (!finalRes.ok) {
        toast.error(payload.error ?? "Publish failed");
        return;
      }
      toast.success(force ? `Overwritten — ${payload.rev_id}` : `Published ${payload.rev_id} (all 4 types)`);
      if (payload.renderer?.state === "failed") toast.error(`Published, but not sent to the bot: ${payload.renderer.error}`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Publish failed");
    } finally {
      setBusy(false);
    }
  }

  async function reopen() {
    if (!card) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/cards/${card.card_id}/reopen`, { method: "POST" });
      if (!res.ok) {
        toast.error("Reopen failed");
        return;
      }
      toast.success("Card reopened — fields editable again");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function clearWorking() {
    if (!card) return;
    if (!window.confirm("Clear the saved working image? The card bakes from raw artwork again.")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/cards/${card.card_id}/edited-art`, { method: "DELETE" });
      if (!res.ok) {
        toast.error("Clear failed");
        return;
      }
      toast.success("Working image cleared — back to raw art");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function deleteCard(force: boolean) {
    if (!card) return;
    if (
      !window.confirm(
        force
          ? `HARD DELETE card ${card.card_id}?\n\nRemoves the published card, ALL its revisions and ALL baked artifacts. Nothing is recoverable.`
          : `Delete DRAFT card ${card.card_id}? Its working image is removed too.`
      )
    ) {
      return;
    }
    if (force && !window.confirm("Final check: delete with all history and artifacts?")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/cards/${card.card_id}${force ? "?force=1" : ""}`, {
        method: "DELETE",
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error ?? "Delete failed");
        return;
      }
      toast.success(force ? "Card, revisions and artifacts deleted" : "Draft deleted");
      setSelectedId(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function patchCard(fields: Record<string, string>) {
    if (!card) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/cards/${card.card_id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(fields),
      });
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({ error: "Update failed" }));
        toast.error(error);
        return;
      }
      toast.success("Card updated");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function deleteCharacter() {
    if (!data) return;
    const { character: c, totals } = data;
    if (!window.confirm(
      `DELETE CHARACTER "${c.name}"?\n\nRemoves ALL ${totals.variants} variant cards, ` +
        `ALL ${totals.revisions} revisions and ALL ${totals.artifacts} baked artifacts. Nothing is recoverable.`
    )) return;
    const typed = window.prompt(`Type the character id to confirm deletion:\n${c.character_id}`);
    if (typed !== c.character_id) {
      toast.error("Confirmation did not match — nothing deleted");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/characters/${characterId}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirm: c.character_id }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error ?? "Delete failed");
        return;
      }
      toast.success(`Deleted ${c.character_id} (${payload.artifacts_removed} artifacts removed)`);
      window.location.href = "/registry";
    } finally {
      setBusy(false);
    }
  }

  /* ── view ───────────────────────────────────────────────────── */

  const { character, totals } = data;

  return (
    <div className="px-5 pb-10 pt-5 sm:px-7">
      {/* top strip: identity + totals */}
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-2xl font-bold tracking-tight">{character.name}</h1>
        <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-foreground/80">
          {character.area}
        </span>
        <code className="text-[11px] text-muted-foreground">{character.character_id}</code>
        <span className="ml-auto flex flex-wrap gap-2 text-[11px] font-bold">
          <span className="rounded-full px-2.5 py-1 text-muted-foreground">{totals.variants} variants</span>
          <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-emerald-400">{totals.published} published</span>
          <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-amber-400">{totals.revisions} revisions</span>
          <span className="rounded-full bg-sky-500/15 px-2.5 py-1 text-sky-400">{totals.artifacts} artifacts</span>
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* ── LEFT: operations + revision history ── */}
        <div className="min-w-0 space-y-4">
          {/* variant switcher */}
          <div className="flex flex-wrap items-center gap-2">
            {data.cards.map((k) => (
              <button
                key={k.card_id}
                onClick={() => setSelectedId(k.card_id)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  card?.card_id === k.card_id
                    ? "border-foreground/30 bg-accent text-accent-foreground"
                    : "border-border bg-card/70 text-muted-foreground hover:border-foreground/20 hover:text-foreground"
                }`}
              >
                {k.variant}
                <span className={`ml-1.5 text-[9px] font-bold uppercase ${k.status === "published" ? "text-emerald-400" : "text-amber-400"}`}>
                  {k.status}
                </span>
              </button>
            ))}
            <Link
              href="/registry"
              className="rounded-xl border border-dashed border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              + variant (via Registry)
            </Link>
          </div>

          {card && (
            <RendererStatus cardId={card.card_id} revId={card.rev_id} renderer={card.renderer}
              disabled={busy} onChanged={load} />
          )}

          {/* operations bar */}
          {card && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card/70 p-3">
              <Link
                href={`/studio/${card.card_id}`}
                className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Open Studio ↗
              </Link>
              {isDraft && (
                <Button size="sm" variant="outline" isDisabled={busy}
                  onPress={() => fileRef?.click()}>
                  {card.image ? "Replace artwork" : "Upload artwork"}
                </Button>
              )}
              {isDraft && card.image && (
                <Button size="sm" variant="primary" isDisabled={busy} onPress={() => void publish(false)}>
                  {card.rev_id ? "Publish · all 4 types" : "Publish"}
                </Button>
              )}
              {isDraft && card.rev_id && (
                <Button size="sm" variant="danger" isDisabled={busy} onPress={() => void publish(true)}>
                  Hard overwrite
                </Button>
              )}
              {!isDraft && (
                <Button size="sm" variant="danger-soft" isDisabled={busy} onPress={() => void reopen()}>
                  Reopen
                </Button>
              )}
              {hasWorking && isDraft && (
                <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => void clearWorking()}>
                  Clear working image
                </Button>
              )}
              {isDraft && !card.rev_id && (
                <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => void deleteCard(false)}>
                  Delete draft
                </Button>
              )}
              {card.rev_id && (
                <Button size="sm" variant="danger" isDisabled={busy} onPress={() => void deleteCard(true)}>
                  Delete card
                </Button>
              )}
              <input
                ref={setFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void uploadArt(f);
                  e.target.value = "";
                }}
              />
            </div>
          )}

          {/* revision history */}
          <section className="rounded-2xl border border-border bg-card/70">
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <h2 className="text-sm font-bold uppercase tracking-widest text-muted-foreground">
                Revision history — {card?.variant ?? "—"} variant
              </h2>
              <span className="text-[10px] text-muted-foreground/60">
                baked per type · min one row per publish
              </span>
            </div>
            {card && card.revisions.length === 0 ? (
              <p className="px-4 py-6 text-sm text-muted-foreground">
                No revisions yet — publish to create the first one.
              </p>
            ) : (
              card && (
                <div className="divide-y divide-border/60">
                  {card.revisions.map((rev) => (
                    <div
                      key={rev.rev_id}
                      className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 ${
                        rev.rev_id === card.rev_id ? "bg-emerald-500/5" : ""
                      }`}
                    >
                      <code className="text-xs font-bold">{rev.rev_id}</code>
                      {rev.rev_id === card.rev_id && (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-400">
                          current
                        </span>
                      )}
                      <span className="text-[10px] text-muted-foreground/70">
                        {new Date(rev.created_at).toLocaleString()} · {timeAgo(rev.created_at)}
                      </span>
                      <span className="max-w-[160px] truncate text-[9px] text-muted-foreground/50" title={rev.engine ?? ""}>
                        {rev.engine ?? "unknown engine"}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                          rev.edited ? "bg-sky-500/15 text-sky-400" : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {rev.edited ? "edited bake" : "raw bake"}
                      </span>
                      <div className="ml-auto flex gap-1.5">
                        {rev.tiers.map((tier) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <a
                            key={tier}
                            href={`/api/cards/${card.card_id}/revisions/${rev.rev_id}/${tier}`}
                            target="_blank"
                            rel="noopener"
                            title={`Open full-size ${rev.rev_id} · ${tier}`}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={`/api/cards/${card.card_id}/revisions/${rev.rev_id}/${tier}`}
                              alt={tier}
                              className="h-12 w-[34px] rounded border border-border bg-muted object-cover"
                            />
                          </a>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}
          </section>

          {/* danger zone */}
          <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-500/30 bg-red-500/5 p-3">
            <p className="max-w-[70ch] text-[11px] leading-tight text-red-400/90">
              <strong>Danger zone.</strong> Deleting the character wipes every variant card,
              every revision and every artifact from the ledger and the object store.
            </p>
            <Button size="sm" variant="danger" isDisabled={busy} onPress={() => void deleteCharacter()}>
              Delete character
            </Button>
          </section>
        </div>

        {/* ── RIGHT: preview + info + general info ── */}
        <aside className="w-full space-y-4 lg:sticky lg:top-5 lg:h-fit">
          {/* preview */}
          {card && (
            <div
              className="relative overflow-hidden rounded-2xl border border-border bg-muted/40"
              style={{ aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}` }}
            >
              {card.image ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={
                      hasWorking
                        ? `/api/cards/${card.card_id}/image?edited=1&v=${card.edit_hash ?? ""}`
                        : `/api/cards/${card.card_id}/image?v=${card.image_hash ?? ""}`
                    }
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={barPreview(card.area, card.variant, card.edition)}
                    alt=""
                    className="absolute inset-0 h-full w-full"
                  />
                </>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  no artwork yet — upload from the left
                </div>
              )}
              <span
                className={`absolute right-2 top-2 rounded px-2 py-0.5 text-[9px] font-bold uppercase ${
                  card.status === "published"
                    ? "bg-emerald-500/80 text-white"
                    : "bg-amber-500/80 text-white"
                }`}
              >
                {card.status}
              </span>
            </div>
          )}

          {/* info beneath the preview */}
          {card && (
            <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 rounded-2xl border border-border bg-card/70 p-3 text-[11px]">
              <dt className="text-muted-foreground/70">Card</dt>
              <dd><code>{card.card_id}</code></dd>
              <dt className="text-muted-foreground/70">Bake source</dt>
              <dd>{hasWorking ? "working image (edited)" : "raw artwork"}</dd>
              <dt className="text-muted-foreground/70">Raw art</dt>
              <dd><code className="break-all">{card.image ?? "—"}</code></dd>
              <dt className="text-muted-foreground/70">Raw hash</dt>
              <dd><code className="break-all text-muted-foreground/60">{card.image_hash ? `${card.image_hash.slice(0, 20)}…` : "—"}</code></dd>
              <dt className="text-muted-foreground/70">Working img</dt>
              <dd><code className="break-all">{card.edited_image ?? "—"}</code></dd>
              <dt className="text-muted-foreground/70">Edit hash</dt>
              <dd><code className="break-all text-muted-foreground/60">{card.edit_hash ? `${card.edit_hash.slice(0, 20)}…` : "—"}</code></dd>
              <dt className="text-muted-foreground/70">Current rev</dt>
              <dd>{card.rev_id ? <code>{card.rev_id}</code> : "—"}</dd>
              <dt className="text-muted-foreground/70">Created</dt>
              <dd>{new Date(card.created_at).toLocaleString()}</dd>
              <dt className="text-muted-foreground/70">Updated</dt>
              <dd>{new Date(card.updated_at).toLocaleString()}</dd>
            </dl>
          )}

          {/* general info editor */}
          {card && <GeneralInfo character={character} card={card} isDraft={Boolean(isDraft)} busy={busy} onSaved={load} onPatchCard={(f) => patchCard(f)} />}
        </aside>
      </div>
    </div>
  );
}

function GeneralInfo({
  character,
  card,
  isDraft,
  busy,
  onSaved,
  onPatchCard,
}: {
  character: Dossier["character"];
  card: CardMeta;
  isDraft: boolean;
  busy: boolean;
  onSaved: () => Promise<void>;
  onPatchCard: (fields: Record<string, string>) => Promise<void>;
}) {
  const toast = useToast();
  const [name, setName] = useState(character.name);
  const [area, setArea] = useState(character.area);
  const [variant, setVariant] = useState(card.variant);
  const [editionId, setEditionId] = useState(card.edition);
  const [saving, setSaving] = useState(false);
  const dirty =
    name !== character.name || area !== character.area ||
    (isDraft && (variant !== card.variant || editionId !== card.edition));

  useEffect(() => {
    setName(character.name);
    setArea(character.area);
    setVariant(card.variant);
    setEditionId(card.edition);
  }, [character.name, character.area, card.variant, card.edition]);

  async function save() {
    setSaving(true);
    try {
      if (name.trim() && (name !== character.name || area !== character.area)) {
        const res = await fetch(`/api/characters/${character.character_id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: name.trim(), area }),
        });
        if (!res.ok) {
          const { error } = await res.json().catch(() => ({ error: "Save failed" }));
          toast.error(error);
          return;
        }
      }
      if (isDraft && (variant !== card.variant || editionId !== card.edition)) {
        const res = await fetch(`/api/cards/${card.card_id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ variant, edition: editionId }),
        });
        if (!res.ok) {
          const { error } = await res.json().catch(() => ({ error: "Save failed" }));
          toast.error(error);
          return;
        }
      }
      toast.success("General info saved");
      await onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card/70 p-4">
      <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
        General info
      </p>
      <label className="block space-y-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
        <span>Character name</span>
        <Input aria-label="Character name" value={name} onChange={(e) => setName(e.target.value)}
          className="w-full" disabled={busy || saving} />
      </label>
      <label className="block space-y-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
        <span>Area</span>
        <SimpleSelect label="Area" value={area} options={AREA_OPTIONS}
          disabled={busy || saving} onChange={setArea} className="w-full" />
      </label>
      {isDraft && (
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
            <span>Variant</span>
            <Input aria-label="Variant" value={variant} onChange={(e) => setVariant(e.target.value)}
              disabled={busy || saving} />
          </label>
          <label className="block space-y-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
            <span>Edition</span>
            <SimpleSelect label="Edition" value={editionId} options={EDITIONS.map((e) => e.id)}
              disabled={busy || saving} onChange={setEditionId} className="w-full" />
          </label>
        </div>
      )}
      {isDraft && (
        <p className="text-[9px] text-muted-foreground/60">
          Variant/Edition lock once a card is published — reopen first.
        </p>
      )}
      <Button
        size="sm"
        variant="primary"
        isDisabled={busy || saving || !dirty}
        isIconOnly={false}
        onPress={() => void save()}
      >
        {saving ? "Saving…" : "Save general info"}
      </Button>
    </div>
  );
}
