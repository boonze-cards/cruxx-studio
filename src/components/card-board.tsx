"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Input } from "@heroui/react";
import { ToastProvider, useToast } from "@/components/toast";
import { SimpleSelect } from "@/components/simple-select";
import { AREA_OPTIONS } from "@/lib/areas";
import { EDITIONS } from "@/lib/editions";
import { CARD_WIDTH, CARD_HEIGHT, barOverlaySvg } from "@/lib/cardSvg";
import {
  bakeEdition,
  drawEditedArt,
  sha256Hex,
  DEFAULT_EDIT,
  type EditState,
} from "@/lib/bake";

/**
 * Card board — the v1 studio.
 *
 * · live interactive photo editor: zoom / pan / exposure on a canvas that is
 *   pixel-identical to what publish bakes (same drawImage pipeline)
 * · one image, one imposed bar: AREA · VARIANT · EDITION
 * · every publish bakes ALL card types (Common / Rare / Epic / Legendary)
 * · revision history per character → variant → type (baked artifacts from
 *   the ledger)
 */

interface CardData {
  card_id: string;
  character_id: string;
  area: string;
  variant: string;
  edition: string;
  image: string | null;
  status: "draft" | "published";
  rev_id: string | null;
  image_hash: string | null;
  updated_at: string;
}

interface CharacterData {
  character_id: string;
  name: string;
  area: string;
  cards: CardData[];
}

interface RevisionRow {
  rev_id: string;
  schema_version: number;
  tiers: string[];
  variants: Record<string, string>;
  engine: string | null;
  image_hash: string | null;
  created_at: string;
}

function artUrl(cardId: string): string {
  return `/api/cards/${cardId}/image`;
}

function barPreviewDataUri(area: string, variant: string, edition: string, accent: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    barOverlaySvg({ area, variant, edition, accent })
  )}`;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
      <span className="px-0.5">{label}</span>
      {children}
    </label>
  );
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  disabled,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <Field label={`${label} ${format ? format(value) : value.toFixed(2)}`}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1 w-full cursor-pointer appearance-none rounded-full bg-muted-foreground/25 accent-foreground"
      />
    </Field>
  );
}

/** ────────────────────────── one card ────────────────────────── */

function CardTile({ card, onChanged }: { card: CardData; onChanged: () => void }) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const artImgRef = useRef<HTMLImageElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(card);
  const [edit, setEdit] = useState<EditState>({ ...DEFAULT_EDIT });
  const [showEditor, setShowEditor] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [revisions, setRevisions] = useState<RevisionRow[] | null>(null);
  const drawToken = useRef(0);

  useEffect(() => {
    setDraft(card);
  }, [card]);

  const isDraft = draft.status === "draft";

  /* ── live preview: identical pixels to the publish bake ── */
  const redraw = useCallback(
    async (editState: EditState) => {
      const canvas = canvasRef.current;
      const art = artImgRef.current;
      if (!canvas || !art) return;
      const token = ++drawToken.current;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // eslint-disable-next-line @next/next/no-img-element
      const overlay = new Image();
      overlay.src = barPreviewDataUri(
        draft.area,
        draft.variant,
        EDITIONS.find((e) => e.id === draft.edition)?.label ?? "Common",
        (EDITIONS.find((e) => e.id === draft.edition) ?? EDITIONS[0]).accent
      );
      try {
        await overlay.decode();
      } catch {
        /* svg decode fail → draw whatever is there */
      }
      if (token !== drawToken.current) return; // superseded

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawEditedArt(ctx, art, editState);
      ctx.drawImage(overlay, 0, 0);
    },
    [draft.area, draft.variant, draft.edition]
  );

  /* (re)load the raw art when it changes, then draw */
  useEffect(() => {
    if (!draft.image) {
      artImgRef.current = null;
      return;
    }
    // eslint-disable-next-line @next/next/no-img-element
    const img = new Image();
    img.src = `${artUrl(draft.card_id)}?v=${draft.image_hash ?? ""}`;
    let cancelled = false;
    img
      .decode()
      .then(() => {
        if (cancelled) return;
        artImgRef.current = img;
        void redraw(edit);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.card_id, draft.image, draft.image_hash]);

  /* redraw on every edit / field change */
  useEffect(() => {
    void redraw(edit);
  }, [edit, redraw]);

  /* drag-to-pan on the preview canvas */
  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (edit.zoom <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startY = e.clientY;
    const startPan = { panX: edit.panX, panY: edit.panY };
    const canvas = e.currentTarget;
    function onMove(ev: PointerEvent) {
      const rect = canvas.getBoundingClientRect();
      const dx = (ev.clientX - startX) / rect.height;
      const dy = (ev.clientY - startY) / rect.height;
      setEdit((s) => ({
        ...s,
        panX: clamp(startPan.panX + dx * 2, -0.5, 0.5),
        panY: clamp(startPan.panY + dy * 2, -0.5, 0.5),
      }));
    }
    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  async function patch(fields: Record<string, string>) {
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
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    setBusy(true);
    try {
      const form = new FormData();
      form.append("image", file);
      const res = await fetch(`/api/cards/${card.card_id}/upload`, {
        method: "POST",
        body: form,
      });
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({ error: "Upload failed" }));
        toast.error(error);
        return;
      }
      setEdit({ ...DEFAULT_EDIT });
      toast.success("Artwork uploaded");
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function publish(force: boolean) {
    setBusy(true);
    try {
      // hash the artwork the designer is publishing (crypto.subtle)
      const artRes = await fetch(artUrl(card.card_id));
      if (!artRes.ok) {
        toast.error("Upload artwork before publishing");
        return;
      }
      const bytes = await artRes.arrayBuffer();
      const imageHash = await sha256Hex(bytes);

      // ALL card types are baked per revision (Common → Legendary)
      const publishId = crypto.randomUUID();
      for (const edition of EDITIONS) {
        const blob = await bakeEdition(
          `${artUrl(card.card_id)}?v=${draft.image_hash ?? Date.now()}`,
          { area: draft.area, variant: draft.variant },
          { label: edition.label, accent: edition.accent },
          edit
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

      const res = await fetch(`/api/cards/${card.card_id}/publish/finalize`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          publish_id: publishId,
          image_hash: imageHash,
          edit,
          force,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Publish failed");
        return;
      }
      setRevisions(null); // history changed
      toast.success(
        force ? `Overwritten — ${data.rev_id}` : `Published ${data.rev_id} (4 types)`
      );
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Publish failed");
    } finally {
      setBusy(false);
    }
  }

  async function loadRevisions() {
    if (revisions) return;
    const res = await fetch(`/api/cards/${card.card_id}/revisions`, { cache: "no-store" });
    if (!res.ok) {
      toast.error("History unavailable");
      return;
    }
    const data = (await res.json()) as { revisions: RevisionRow[] };
    setRevisions(data.revisions);
  }

  const editionMeta = EDITIONS.find((e) => e.id === draft.edition) ?? EDITIONS[0];

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card/70 p-4">
      <div className="flex gap-5">
        {/* live preview canvas */}
        <div
          className="relative w-[180px] shrink-0 overflow-hidden rounded-xl border border-border bg-muted/40"
          style={{ aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}` }}
        >
          {draft.image ? (
            <canvas
              ref={canvasRef}
              width={CARD_WIDTH}
              height={CARD_HEIGHT}
              onPointerDown={onPointerDown}
              className={`h-full w-full ${edit.zoom > 1 && isDraft ? "cursor-grab active:cursor-grabbing" : ""}`}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground">
              no artwork
            </div>
          )}
        </div>

        {/* fields */}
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
          </div>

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
            {draft.image && isDraft && (
              <Button
                size="sm"
                variant={showEditor ? "primary" : "outline"}
                isDisabled={busy}
                onPress={() => setShowEditor((v) => !v)}
              >
                {showEditor ? "Close editor" : "Edit photo"}
              </Button>
            )}
            {card.status === "published" && (
              <Button
                size="sm"
                variant="danger-soft"
                isDisabled={busy}
                onPress={async () => {
                  setBusy(true);
                  try {
                    const res = await fetch(`/api/cards/${card.card_id}/reopen`, { method: "POST" });
                    if (!res.ok) {
                      toast.error("Reopen failed");
                      return;
                    }
                    toast.success("Card reopened for editing");
                    onChanged();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Reopen (edit published)
              </Button>
            )}
            {!draft.image && isDraft && (
              <Button size="sm" variant="outline" isDisabled={busy}
                onPress={() => fileRef.current?.click()}>
                Upload art
              </Button>
            )}
            {draft.image && isDraft && (
              <Button size="sm" variant="primary" isDisabled={busy}
                onPress={() => void publish(false)}>
                {card.rev_id ? "Publish · all 4 types" : "Publish"}
              </Button>
            )}
            {isDraft && card.rev_id && (
              <Button size="sm" variant="danger" isDisabled={busy}
                onPress={() => void publish(true)}>
                Hard overwrite (no history)
              </Button>
            )}
            {card.rev_id && (
              <Button
                size="sm"
                variant="ghost"
                isDisabled={busy}
                onPress={() => {
                  setShowHistory((v) => !v);
                  void loadRevisions();
                }}
              >
                {showHistory ? "Hide history" : "History"}
              </Button>
            )}
            {isDraft && !card.rev_id && !card.image && (
              <Button
                size="sm"
                variant="ghost"
                isDisabled={busy}
                onPress={async () => {
                  setBusy(true);
                  try {
                    const res = await fetch(`/api/cards/${card.card_id}`, { method: "DELETE" });
                    if (!res.ok) {
                      toast.error("Delete failed");
                      return;
                    }
                    toast.success("Draft deleted");
                    onChanged();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Delete draft
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* photo editor controls */}
      {showEditor && draft.image && isDraft && (
        <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-4">
          <div className="hidden">{/* file input lives above; replace triggers it */}</div>
          <Button
            size="sm"
            variant="outline"
            isDisabled={busy}
            className="sm:col-span-1 sm:row-start-1 self-end"
            onPress={() => fileRef.current?.click()}
          >
            Replace art
          </Button>
          <Slider
            label="Zoom"
            value={edit.zoom}
            min={1}
            max={2.5}
            step={0.01}
            format={(v) => `${v.toFixed(2)}×`}
            disabled={busy}
            onChange={(zoom) => setEdit((s) => ({ ...s, zoom }))}
          />
          <Slider
            label="Brightness"
            value={edit.brightness}
            min={0.5}
            max={1.6}
            step={0.01}
            disabled={busy}
            onChange={(brightness) => setEdit((s) => ({ ...s, brightness }))}
          />
          <Slider
            label="Contrast"
            value={edit.contrast}
            min={0.5}
            max={1.6}
            step={0.01}
            disabled={busy}
            onChange={(contrast) => setEdit((s) => ({ ...s, contrast }))}
          />
          <Slider
            label="Saturation"
            value={edit.saturation}
            min={0}
            max={2}
            step={0.01}
            disabled={busy}
            onChange={(saturation) => setEdit((s) => ({ ...s, saturation }))}
          />
          <p className="text-[10px] text-muted-foreground sm:col-span-3">
            Drag the preview to pan (zoom &gt; 1×). Everything you see is exactly what gets baked
            into all 4 card types.
          </p>
          <div className="sm:text-right">
            <Button
              size="sm"
              variant="ghost"
              isDisabled={busy}
              onPress={() => setEdit({ ...DEFAULT_EDIT })}
            >
              Reset edits
            </Button>
          </div>
        </div>
      )}

      {/* revision history: character → variant → revs × types */}
      {showHistory && card.rev_id && (
        <div className="rounded-xl border border-border bg-muted/20 p-4">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
            Revisions — {card.variant} variant, baked per type
          </p>
          {revisions === null ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : revisions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No revisions yet.</p>
          ) : (
            <div className="space-y-2">
              {revisions.map((rev) => (
                <div
                  key={rev.rev_id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/60 py-2 last:border-0"
                >
                  <code className="text-xs font-semibold">{rev.rev_id}</code>
                  <span className="text-[10px] text-muted-foreground">
                    {new Date(rev.created_at).toLocaleString()}
                  </span>
                  <span className="text-[10px] text-muted-foreground/70">
                    {rev.tiers.join(" · ")}
                  </span>
                  <div className="ml-auto flex gap-1">
                    {rev.tiers.map((tier) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={tier}
                        src={`/api/cards/${card.card_id}/revisions/${rev.rev_id}/${tier}`}
                        alt={tier}
                        title={`${rev.rev_id} · ${tier}`}
                        className="h-10 w-[28px] rounded border border-border bg-muted object-cover"
                      />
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

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("blob read failed"));
    reader.readAsDataURL(blob);
  });
}

function Board() {
  const toast = useToast();
  const [characters, setCharacters] = useState<CharacterData[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("");
  const [newArea, setNewArea] = useState("Music");
  const [variantTarget, setVariantTarget] = useState<string | null>(null);
  const [variantName, setVariantName] = useState("");
  const [addingVariant, setAddingVariant] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/characters", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { characters: CharacterData[] };
      setCharacters(data.characters);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function addCharacter() {
    const name = newName.trim();
    if (!name) return;
    const res = await fetch("/api/characters", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, area: newArea }),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({ error: "Failed" }));
      toast.error(error);
      return;
    }
    setNewName("");
    toast.success(`Added ${name}`);
    void load();
  }

  async function addVariant(characterId: string, area: string) {
    setAddingVariant(true);
    try {
      const res = await fetch("/api/cards", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          character_id: characterId,
          variant: variantName.trim() || "Base",
          area,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Failed to open variant");
        return;
      }
      setVariantTarget(null);
      setVariantName("");
      toast.success(`Variant opened: ${data.card_id}`);
      void load();
    } finally {
      setAddingVariant(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* add character */}
      <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-border bg-card/70 p-4">
        <Field label="New character">
          <Input
            aria-label="New character"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="w-60"
            placeholder="Name…"
          />
        </Field>
        <SimpleSelect
          label="Area"
          value={newArea}
          options={AREA_OPTIONS}
          onChange={setNewArea}
          className="max-w-40 w-full"
        />
        <Button size="sm" variant="primary" onPress={() => void addCharacter()}>
          Add
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading roster…</p>
      ) : (
        characters.map((c) => (
          <section key={c.character_id} className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-lg font-bold tracking-tight">{c.name}</h3>
              <span className="text-[11px] font-semibold text-muted-foreground">
                {c.area} · {c.cards.length} variant{c.cards.length === 1 ? "" : "s"}
              </span>
              <Button
                size="sm"
                variant="outline"
                onPress={() => setVariantTarget(variantTarget === c.character_id ? null : c.character_id)}
              >
                + Variant
              </Button>
            </div>

            {variantTarget === c.character_id && (
              <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-muted/20 p-3">
                <Field label="Variant name">
                  <Input
                    aria-label="Variant name"
                    value={variantName}
                    onChange={(e) => setVariantName(e.target.value)}
                    className="w-52"
                    placeholder="Base, Neon, Retro…"
                  />
                </Field>
                <Button
                  size="sm"
                  variant="primary"
                  isDisabled={addingVariant}
                  onPress={() => void addVariant(c.character_id, c.area)}
                >
                  Open draft card
                </Button>
              </div>
            )}

            {c.cards.map((card) => (
              <CardTile key={card.card_id} card={card} onChanged={() => void load()} />
            ))}
          </section>
        ))
      )}
    </div>
  );
}

export default function CardBoard() {
  return (
    <ToastProvider>
      <Board />
    </ToastProvider>
  );
}
