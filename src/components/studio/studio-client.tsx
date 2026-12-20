"use client";

import dynamic from "next/dynamic";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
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
 * Cruxx Studio — rich editing workspace for ONE card.
 *
 * The photo editing UI is the embedded **Filerobot Image Editor** (MIT,
 * battle-tested): crop, rotate, flip, fine-tune (brightness/contrast/
 * hue/saturation/warmth/blur…), filters, resize, annotate. Our system adds
 * only the imposed AREA·VARIANT·EDITION bar at bake time.
 *
 * Workflow: edit → the editor's Save persists the working image
 * (`art/<id>.edited.png`, hashed into the revision fingerprint) → publish
 * bakes ALL four card types from it. One publish ⇢ Common→Legendary.
 */

interface CardData {
  card_id: string;
  name: string;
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
}

interface RosterPayload {
  characters: Array<{ character_id: string; name: string; cards: Omit<CardData, "name">[] }>;
}

interface RevisionRow {
  rev_id: string;
  tiers: string[];
  created_at: string;
  edit_hash: string | null;
}

/* ─────────────────────────── helpers ─────────────────────────── */

function rawArtUrl(cardId: string): string {
  return `/api/cards/${cardId}/image`;
}

function barDataUri(area: string, variant: string, edition: string, accent: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    barOverlaySvg({ area, variant, edition, accent })
  )}`;
}

const editorShellStyles = `
  .FIE_root, .FIE_workspace-root, .FIE_tools-bar-wrapper { font-family: inherit; }
`;

/** konva-based editor must never be SSR-bundled — client-only chunk */
const FilerobotImageEditor = dynamic(() => import("react-filerobot-image-editor"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
      Loading editor…
    </div>
  ),
});

const TABS = {
  ADJUST: "Adjust",
  FILTERS: "Filters",
  ANNOTATE: "Annotate",
  RESIZE: "Resize",
} as const;

/* ─────────────────────────── studio ─────────────────────────── */

export function StudioClient() {
  return (
    <ToastProvider>
      <Suspense
        fallback={
          <div className="flex h-dvh items-center justify-center text-sm text-muted-foreground">
            Loading studio…
          </div>
        }
      >
        <Studio />
      </Suspense>
    </ToastProvider>
  );
}

function Studio() {
  const toast = useToast();
  const router = useRouter();
  const params = useParams<{ card_id: string }>();
  const cardId = params.card_id;

  const [card, setCard] = useState<CardData | null>(null);
  const [busy, setBusy] = useState(false);
  const [revisions, setRevisions] = useState<RevisionRow[] | null>(null);
  // what the editor is currently editing (raw art / saved working image /
  // a historical revision pulled back in as the base)
  const [editorSource, setEditorSource] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState("raw artwork");

  /* fetch the card */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/characters", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as RosterPayload;
      let found: CardData | null = null;
      for (const c of data.characters) {
        for (const k of c.cards) {
          if (k.card_id === cardId) found = { ...k, name: c.name };
        }
      }
      if (cancelled) return;
      if (!found) {
        toast.error("Card not found");
        router.push("/");
        return;
      }
      setCard(found);
      setEditorSource(workingArtUrl(found));
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardId]);

  /* the bake source artwork: edited working image when present */
  function workingArtUrl(c: CardData): string {
    return c.edited_image
      ? `${rawArtUrl(c.card_id)}?edited=1&v=${c.edit_hash ?? ""}`
      : `${rawArtUrl(c.card_id)}?v=${c.image_hash ?? ""}`;
  }

  /* editor's save handler → persist working image */
  async function persistEdited(
    saved: { imageBase64?: string; imageCanvas?: HTMLCanvasElement },
    silent = false
  ): Promise<string | null> {
    let dataUrl: string | null = null;
    if (saved.imageBase64) dataUrl = saved.imageBase64;
    else if (saved.imageCanvas) dataUrl = saved.imageCanvas.toDataURL("image/png");
    if (!dataUrl) {
      toast.error("Editor returned no image");
      return null;
    }
    const blob = await (await fetch(dataUrl)).blob();
    const form = new FormData();
    try {
      form.append("image", await shrinkPhoto(new File([blob], `${cardId}.edited.png`, { type: "image/png" })));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Save failed");
      return null;
    }
    const res = await fetch(`/api/cards/${cardId}/edited-art`, { method: "POST", body: form });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: "Save failed" }));
      if (!silent) toast.error(error);
      return null;
    }
    const { edit_hash } = (await res.json()) as { edit_hash: string };
    if (!silent) toast.success("Working image saved — it is what publish bakes");
    return edit_hash;
  }

  async function refresh(): Promise<void> {
    const res = await fetch("/api/characters", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as RosterPayload;
    let found: CardData | null = null;
    for (const c of data.characters) {
      for (const k of c.cards) {
        if (k.card_id === cardId) found = { ...k, name: c.name };
      }
    }
    if (found) setCard(found);
    setRevisions(null);
  }

  async function patchFields(fields: Record<string, string>) {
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
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function publish(force: boolean) {
    if (!card) return;
    setBusy(true);
    try {
      // the working image (edited if saved, raw otherwise) is what bakes
      const artSrc = `${workingArtUrl(card)}${card.edited_image ? "" : ""}`;
      const artRes = await fetch(artSrc);
      if (!artRes.ok) {
        toast.error("Upload artwork before publishing");
        return;
      }
      const imageHash = await sha256Hex(await artRes.arrayBuffer());

      // one publish ⇢ all four card types
      const publishId = crypto.randomUUID();
      const cacheFreeSrc = `${artSrc}&t=${Date.now()}`;
      for (const edition of EDITIONS) {
        const blob = await bakeEdition(cacheFreeSrc, { area: card.area, variant: card.variant }, {
          label: edition.label,
          accent: edition.accent,
        });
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

      const res = await fetch(`/api/cards/${card.card_id}/publish/finalize`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          publish_id: publishId,
          image_hash: imageHash,
          edit_hash: card.edit_hash ?? undefined,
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
      await refresh();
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
      toast.success("Card reopened");
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function loadHistory() {
    if (revisions) return;
    const res = await fetch(`/api/cards/${cardId}/revisions`, { cache: "no-store" });
    if (!res.ok) {
      toast.error("History unavailable");
      return;
    }
    const data = (await res.json()) as { revisions: RevisionRow[] };
    setRevisions(data.revisions);
  }

  function useRevisionAsSource(rev: RevisionRow) {
    const url = `/api/cards/${cardId}/revisions/${rev.rev_id}/${rev.tiers[0] ?? "Common"}`;
    setEditorSource(url);
    setSourceLabel(`revision ${rev.rev_id.slice(0, 10)}…`);
    toast.success("Revision loaded as editor base — save to make it the working image");
  }

  function resetToRaw() {
    if (!card) return;
    setEditorSource(`${rawArtUrl(card.card_id)}?v=${card.image_hash ?? Date.now()}`);
    setSourceLabel("raw artwork");
  }

  const isDraft = card?.status === "draft";
  const editionMeta = EDITIONS.find((e) => e.id === card?.edition) ?? EDITIONS[0];

  if (!card) {
    return (
      <div className="flex h-dvh items-center justify-center text-sm text-muted-foreground">
        Loading studio…
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <style>{editorShellStyles}</style>

      {/* header */}
      <header className="flex items-center gap-3 border-b border-border px-4 py-2.5">
        <Link
          href="/"
          className="rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          ← Board
        </Link>
        <span className="text-sm font-bold tracking-tight">{card.name}</span>
        <span className="text-[11px] font-semibold text-muted-foreground">
          {card.variant} · {card.area}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            card.status === "published"
              ? "bg-emerald-500/15 text-emerald-400"
              : "bg-amber-500/15 text-amber-400"
          }`}
        >
          {card.status}
        </span>
        <span className="text-[10px] text-muted-foreground/60">editing: {sourceLabel}</span>
        <Button size="sm" variant="ghost" isDisabled={busy} onPress={resetToRaw}>
          Edit raw art
        </Button>
        {card.status === "published" && (
          <Button size="sm" variant="danger-soft" isDisabled={busy} onPress={() => void reopen()}>
            Reopen
          </Button>
        )}
        <Button size="sm" variant="primary" isDisabled={busy || !card.image}
          onPress={() => void publish(false)}>
          Publish · 4 types
        </Button>
        {card.rev_id && (
          <Button size="sm" variant="danger" isDisabled={busy || !card.image}
            onPress={() => void publish(true)}>
            Hard overwrite
          </Button>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        {/* editor */}
        <main
          className={`min-w-0 flex-1 ${editorSource ? "" : "flex items-center justify-center bg-muted/30"}`}
        >
          {editorSource ? (
            <FilerobotImageEditor
              key={editorSource}
              source={editorSource}
              defaultSavedImageName={card.card_id}
              defaultSavedImageType="png"
              defaultSavedImageQuality={0.92}
              savingPixelRatio={1}
              previewPixelRatio={typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1}
              closeAfterSave={false}
              disableSaveIfNoChanges={false}
              useBackendTranslations={false}
              onBeforeSave={() => false}
              defaultTabId={TABS.ADJUST}
              tabsIds={[TABS.ADJUST, TABS.FILTERS, TABS.ANNOTATE, TABS.RESIZE]}
              onSave={async (saved) => {
                const hash = await persistEdited(saved as never);
                if (hash !== null) {
                  await refresh();
                  setEditorSource(`${rawArtUrl(cardId)}?edited=1&v=${hash}`);
                  setSourceLabel("saved working image");
                }
              }}
            />
          ) : (
            <div className="max-w-xs rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
              No artwork yet — upload art on the Board to open the editor.
            </div>
          )}
        </main>

        {/* right rail */}
        <aside className="flex w-80 shrink-0 flex-col gap-3 overflow-y-auto border-l border-border p-3">
          <div className="space-y-3 rounded-xl border border-border bg-card/60 p-3.5">
            <p className="px-0.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
              Card
            </p>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Area">
                <SimpleSelect
                  label="Area" value={card.area} options={AREA_OPTIONS}
                  disabled={!isDraft || busy}
                  onChange={(area) => void patchFields({ area })}
                  className="w-full"
                />
              </Field>
              <Field label="Variant">
                <Input
                  aria-label="Variant" value={card.variant} disabled={!isDraft || busy}
                  onBlur={(e) => {
                    const variant = e.target.value.trim() || "Base";
                    if (variant !== card.variant) void patchFields({ variant });
                  }}
                  onChange={(e) => setCard((c) => (c ? { ...c, variant: e.target.value } : c))}
                />
              </Field>
              <Field label="Edition">
                <SimpleSelect
                  label="Edition" value={card.edition}
                  options={EDITIONS.map((e) => e.id)} disabled={!isDraft || busy}
                  onChange={(edition) => void patchFields({ edition })}
                  className="w-full"
                />
              </Field>
            </div>
            <RendererStatus cardId={card.card_id} revId={card.rev_id} renderer={card.renderer}
              disabled={busy} onChanged={refresh} />
            {!isDraft && (
              <p className="text-[10px] text-muted-foreground/60">
                Published card — reopen to edit fields. Photo edits are always
                allowed and become the next revision on publish.
              </p>
            )}
          </div>

          {/* live mini-bakes of each type from the working image + the bar */}
          <div className="space-y-2 rounded-xl border border-border bg-card/60 p-3.5">
            <p className="px-0.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
              Card types (one publish bakes all)
            </p>
            <div className="grid grid-cols-4 gap-2">
              {EDITIONS.map((edition) => (
                <div key={edition.id} className="space-y-1 text-center">
                  <div
                    className="relative overflow-hidden rounded border border-border bg-muted/40"
                    style={{ aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}` }}
                  >
                    {card.image && (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`${workingArtUrl(card)}&mw=280`}
                          alt=""
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={barDataUri(card.area, card.variant, edition.label, edition.accent)}
                          alt=""
                          className="absolute inset-0 h-full w-full"
                        />
                      </>
                    )}
                  </div>
                  <span
                    className="block text-[9px] font-bold uppercase tracking-wider"
                    style={{ color: edition.accent }}
                  >
                    {edition.label}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-muted-foreground/60">
              Previews reflect your last saved working image plus the imposed bar
              ({editionMeta.label} style is the card's default badge).
            </p>
          </div>

          {/* history */}
          <div className="space-y-2 rounded-xl border border-border bg-card/60 p-3.5">
            <p className="px-0.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
              Revision history
            </p>
            {!card.rev_id && revisions === null && (
              <p className="text-[11px] text-muted-foreground">No revisions yet.</p>
            )}
            {card.rev_id && revisions === null && (
              <Button size="sm" variant="outline" isDisabled={busy} onPress={() => void loadHistory()}>
                Load history
              </Button>
            )}
            {revisions !== null && (
              <div className={revisions.length === 0 ? "text-[11px] text-muted-foreground" : "space-y-2"}>
                {revisions.length === 0 && <p>No revisions.</p>}
                {revisions.map((rev) => (
                  <div key={rev.rev_id} className="rounded-lg border border-border bg-background/60 p-2">
                    <div className="flex items-center gap-2">
                      <code className="text-[10px] font-semibold">{rev.rev_id}</code>
                      <span className="ml-auto text-[9px] text-muted-foreground/70">
                        {new Date(rev.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      {rev.tiers.map((tier) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={tier}
                          src={`/api/cards/${cardId}/revisions/${rev.rev_id}/${tier}`}
                          alt={tier}
                          title={`${rev.rev_id} · ${tier}`}
                          className="h-9 w-[25px] rounded border border-border bg-muted object-cover"
                        />
                      ))}
                      <button
                        className="ml-auto rounded border border-border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={() => useRevisionAsSource(rev)}
                      >
                        Use as base
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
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
