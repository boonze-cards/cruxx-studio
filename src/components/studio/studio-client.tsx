"use client";

import { Suspense } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Button, Input } from "@heroui/react";
import { useToast, ToastProvider } from "@/components/toast";
import { SimpleSelect } from "@/components/simple-select";
import { AREA_OPTIONS } from "@/lib/areas";
import { EDITIONS } from "@/lib/editions";
import { CARD_WIDTH, CARD_HEIGHT, barOverlaySvg } from "@/lib/cardSvg";
import {
  DEFAULT_EDIT,
  PRESETS,
  bakeEdition,
  drawEditedArt,
  normalizeEdit,
  sha256Hex,
  type EditPatch,
  type EditState,
} from "@/lib/bake";

/**
 * Cruxx Studio — the rich editing workspace for ONE card.
 *
 * · large interactive canvas: drag-pan, wheel-zoom, rotate/flip
 * · light / color / effects stacks with live redraw (identical pixels to bake)
 * · preset looks one click away
 * · live type strip — all four card types previewed with their accents
 * · revision history with per-type thumbnails and edit-state restore
 * · undo / redo, keyboard control, auto-saved edit state (drafts)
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
  edit?: unknown;
}

interface RosterPayload {
  characters: Array<{ character_id: string; name: string; cards: Omit<CardData, "name">[] }>;
}

interface RevisionRow {
  rev_id: string;
  tiers: string[];
  created_at: string;
  engine: string | null;
  edit: unknown;
}

/* ─────────────────────────── helpers ─────────────────────────── */

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function artUrlOf(cardId: string): string {
  return `/api/cards/${cardId}/image`;
}

function barDataUri(area: string, variant: string, edition: string, accent: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    barOverlaySvg({ area, variant, edition, accent })
  )}`;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("blob read failed"));
    reader.readAsDataURL(blob);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image load failed"));
    img.src = src;
  });
}

/** overlay SVG as an Image element (async decode) */
function loadOverlay(
  area: string,
  variant: string,
  edition: string,
  accent: string
): Promise<HTMLImageElement> {
  return loadHtmlImage(barDataUri(area, variant, edition, accent));
}

/* ─────────────────────────── panel primitives ─────────────────────────── */

function PanelTitle({ children }: { children: React.ReactNode }) {
  return (
    <p className="px-0.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
      {children}
    </p>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  suffix,
  neutral,
  onInput,
  disabled,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  neutral: number;
  onInput: (v: number) => void;
  disabled?: boolean;
}) {
  const touched = Math.abs(value - neutral) >= (step ?? 0.001);
  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
        <span>{label}</span>
        <span className={touched ? "text-foreground" : ""}>
          {step < 0.1 ? value.toFixed(2) : String(value)}
          {suffix ?? ""}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onInput(Number(e.target.value))}
        className="h-1 w-full cursor-pointer appearance-none rounded-full bg-muted-foreground/25 accent-foreground"
      />
    </label>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card/60 p-3.5">
      <PanelTitle>{title}</PanelTitle>
      {children}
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

const turnBtn =
  "h-8 rounded-md border border-border bg-background text-sm font-bold text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40";

/* ─────────────────────────── studio ─────────────────────────── */

export function StudioClient() {
  return (
    <ToastProvider>
      <Suspense fallback={<div className="flex h-dvh items-center justify-center text-sm text-muted-foreground">Loading studio…</div>}>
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
  const fileRef = useRef<HTMLInputElement>(null);

  const [card, setCard] = useState<CardData | null>(null);
  const [edit, setEdit] = useState<EditState>({ ...DEFAULT_EDIT });
  const [busy, setBusy] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [revisions, setRevisions] = useState<RevisionRow[] | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  /* art + canvases */
  const artRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLCanvasElement>(null);
  const miniRefs = useRef<Array<HTMLCanvasElement | null>>([]);

  /* undo / redo */
  const past = useRef<EditState[]>([]);
  const future = useRef<EditState[]>([]);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCommitted = useRef<EditState>({ ...DEFAULT_EDIT });

  function refreshUndoFlags(): void {
    setCanUndo(past.current.length > 0);
    setCanRedo(future.current.length > 0);
  }

  /**
   * The one true redraw: stage + all four type minis. These canvases and the
   * publish bake share drawEditedArt — pixels are identical by construction.
   */
  const draw = useCallback(
    (editState: EditState) => {
      const art = artRef.current;
      if (!art) return;
      const ed = normalizeEdit(editState);
      const area = card?.area ?? "";
      const variant = card?.variant ?? "";
      const currentEdition = EDITIONS.find((e) => e.id === card?.edition) ?? EDITIONS[0];

      const stage = stageRef.current;
      if (stage) {
        const ctx = stage.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
          drawEditedArt(ctx, art, ed);
          void loadOverlay(area, variant, currentEdition.label, currentEdition.accent).then(
            (overlay) => ctx.drawImage(overlay, 0, 0)
          );
        }
      }

      EDITIONS.forEach((edition, i) => {
        const mini = miniRefs.current[i];
        if (!mini) return;
        const ctx = mini.getContext("2d");
        if (!ctx) return;
        const s = mini.width / CARD_WIDTH;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, mini.width, mini.height);
        ctx.save();
        ctx.scale(s, s);
        drawEditedArt(ctx, art, ed);
        ctx.restore();
        void loadOverlay(area, variant, edition.label, edition.accent).then((overlay) =>
          ctx.drawImage(overlay, 0, 0, mini.width, mini.height)
        );
      });
    },
    [card?.area, card?.variant, card?.edition]
  );

  /* 1) fetch the card meta once */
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
      const restored = normalizeEdit(found.edit);
      setLastCommitted(restored);
      setEdit(restored);
      setCard(found);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardId]);

  /* 2) load art whenever the raw artwork changes, then draw */
  useEffect(() => {
    if (!card?.image) {
      artRef.current = null;
      return;
    }
    let cancelled = false;
    loadHtmlImage(`${artUrlOf(cardId)}?v=${card.image_hash ?? ""}`)
      .catch(() => null)
      .then((img) => {
        if (cancelled) return;
        artRef.current = img;
      });
    return () => {
      cancelled = true;
    };
  }, [cardId, card?.image, card?.image_hash]);

  /* 3) redraw on edit / field changes */
  useEffect(() => {
    void draw(edit);
  }, [edit, draw]);

  /* commit model: rapid edits coalesce into one undo entry and one save */
  useEffect(() => {
    const norm = normalizeEdit(edit);
    if (JSON.stringify(norm) !== JSON.stringify(lastCommitted.current)) {
      if (commitTimer.current) clearTimeout(commitTimer.current);
      commitTimer.current = setTimeout(() => {
        past.current.push({ ...lastCommitted.current });
        if (past.current.length > 80) past.current.shift();
        future.current = [];
        lastCommitted.current = norm;
        refreshUndoFlags();
        void persistEdit(norm);
      }, 450);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit]);

  function setLastCommitted(ed: EditState): void {
    lastCommitted.current = { ...ed };
  }

  function apply(patch: EditPatch): void {
    setEdit((prev) => normalizeEdit({ ...prev, ...patch }));
  }

  async function persistEdit(next: EditState): Promise<void> {
    if (!card || card.status !== "draft") return;
    setSaveState("saving");
    try {
      const res = await fetch(`/api/cards/${card.card_id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ edit: next }),
      });
      setSaveState(res.ok ? "saved" : "idle");
    } catch {
      setSaveState("idle");
    }
  }

  function undo(): void {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push({ ...lastCommitted.current });
    lastCommitted.current = prev;
    setLastCommitted(prev);
    setEdit(prev);
    void persistEdit(prev);
    refreshUndoFlags();
  }

  function redo(): void {
    const next = future.current.pop();
    if (!next) return;
    past.current.push({ ...lastCommitted.current });
    lastCommitted.current = next;
    setLastCommitted(next);
    setEdit(next);
    void persistEdit(next);
    refreshUndoFlags();
  }

  /* wheel zoom on the stage (non-passive listener) */
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.06 : 1 / 1.06;
      setEdit((prev) => {
        const zoom = clamp(prev.zoom * factor, 1, 3);
        const base = { ...prev, zoom };
        if (zoom === 1) {
          base.panX = 0;
          base.panY = 0;
        }
        return normalizeEdit(base);
      });
    }
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [card?.image]);

  /* drag-to-pan */
  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (edit.zoom <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startY = e.clientY;
    const start = { panX: edit.panX, panY: edit.panY };
    const canvas = e.currentTarget;
    function onMove(ev: PointerEvent) {
      const rect = canvas.getBoundingClientRect();
      const dx = (ev.clientX - startX) / rect.height;
      const dy = (ev.clientY - startY) / rect.height;
      apply({
        panX: clamp(start.panX + dx * 2, -1, 1),
        panY: clamp(start.panY + dy * 2, -1, 1),
      });
    }
    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  /* keyboard control */
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if ((e.metaKey || e.ctrlKey) && (e.key === "z" || e.key === "Z")) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      const step = e.shiftKey ? 0.08 : 0.02;
      switch (e.key) {
        case "ArrowLeft":
          e.preventDefault();
          apply({ panX: clamp(edit.panX + step, -1, 1) });
          break;
        case "ArrowRight":
          e.preventDefault();
          apply({ panX: clamp(edit.panX - step, -1, 1) });
          break;
        case "ArrowUp":
          e.preventDefault();
          apply({ panY: clamp(edit.panY - step, -1, 1) });
          break;
        case "ArrowDown":
          e.preventDefault();
          apply({ panY: clamp(edit.panY + step, -1, 1) });
          break;
        case "+":
        case "=":
          apply({ zoom: clamp(edit.zoom * 1.08, 1, 3) });
          break;
        case "-":
        case "_":
          apply({ zoom: clamp(edit.zoom / 1.08, 1, 3) });
          break;
        case "r":
        case "R":
          apply({ rotate: (((edit.rotate + 90) % 360) as EditState["rotate"]) });
          break;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit]);

  /* ── actions ── */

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

  async function upload(file: File) {
    if (!card) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("image", file);
      const res = await fetch(`/api/cards/${card.card_id}/upload`, { method: "POST", body: form });
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({ error: "Upload failed" }));
        toast.error(error);
        return;
      }
      past.current.push({ ...edit });
      future.current = [];
      setLastCommitted({ ...DEFAULT_EDIT });
      setEdit({ ...DEFAULT_EDIT });
      refreshUndoFlags();
      toast.success("Artwork replaced — edits reset");
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function publish(force: boolean) {
    if (!card) return;
    setBusy(true);
    try {
      const artRes = await fetch(artUrlOf(card.card_id));
      if (!artRes.ok) {
        toast.error("Upload artwork before publishing");
        return;
      }
      const imageHash = await sha256Hex(await artRes.arrayBuffer());

      // one publish ⇢ all four card types (Common → Legendary)
      const publishId = crypto.randomUUID();
      for (const edition of EDITIONS) {
        const blob = await bakeEdition(
          `${artUrlOf(card.card_id)}?v=${card.image_hash ?? Date.now()}`,
          { area: card.area, variant: card.variant },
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
        body: JSON.stringify({ publish_id: publishId, image_hash: imageHash, edit, force }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Publish failed");
        return;
      }
      toast.success(
        force ? `Overwritten — ${data.rev_id}` : `Published ${data.rev_id} (all 4 types)`
      );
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
      toast.success("Card reopened — persistent edits on");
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

  function restoreRev(rev: RevisionRow) {
    const restored = normalizeEdit(rev.edit);
    past.current.push({ ...edit });
    future.current = [];
    setLastCommitted(restored);
    refreshUndoFlags();
    setEdit(restored);
    void persistEdit(restored);
    toast.success(`Restored edits of ${rev.rev_id.slice(0, 12)}…`);
  }

  const isDraft = card?.status === "draft";
  const allNeutral =
    card !== null && JSON.stringify(normalizeEdit(edit)) === JSON.stringify(DEFAULT_EDIT);

  if (!card) {
    return (
      <div className="flex h-dvh items-center justify-center text-sm text-muted-foreground">
        Loading studio…
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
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
        {card.rev_id && (
          <code className="hidden text-[10px] text-muted-foreground/70 xl:inline">{card.rev_id}</code>
        )}
        <span className="text-[10px] text-muted-foreground/60">
          {saveState === "saving" ? "saving…" : saveState === "saved" ? "edits saved" : ""}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <Button size="sm" variant="ghost" isDisabled={!canUndo || busy} onPress={undo}>
            ↶
          </Button>
          <Button size="sm" variant="ghost" isDisabled={!canRedo || busy} onPress={redo}>
            ↷
          </Button>
          <Button size="sm" variant="ghost" isDisabled={allNeutral || busy}
            onPress={() => apply({ ...DEFAULT_EDIT } as EditPatch)}>
            Reset
          </Button>
          <Button size="sm" variant="outline" isDisabled={busy}
            onPress={() => fileRef.current?.click()}>
            {card.image ? "Replace art" : "Upload art"}
          </Button>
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
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* left rail — tools */}
        <aside className="w-64 shrink-0 space-y-3 overflow-y-auto border-r border-border p-3">
          <Panel title="Presets">
            <div className="grid grid-cols-2 gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  disabled={busy || !card.image}
                  onClick={() => apply(p.edits)}
                  className="rounded-md border border-border bg-background px-2 py-1.5 text-[11px] font-semibold hover:bg-muted disabled:opacity-40"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </Panel>

          <Panel title="Transform">
            <SliderRow
              label="Zoom" value={edit.zoom} min={1} max={3} step={0.01} neutral={1}
              suffix="×" disabled={busy || !card.image}
              onInput={(zoom) => apply({ zoom })}
            />
            <div className="grid grid-cols-4 gap-1.5">
              <button className={turnBtn} disabled={busy || !card.image}
                onClick={() => apply({ rotate: (((edit.rotate + 270) % 360) as EditState["rotate"]) })}
                title="Rotate left">↺</button>
              <button className={turnBtn} disabled={busy || !card.image}
                onClick={() => apply({ rotate: (((edit.rotate + 90) % 360) as EditState["rotate"]) })}
                title="Rotate right (R)">↻</button>
              <button className={`${turnBtn} ${edit.flipH ? "text-foreground" : ""}`} disabled={busy || !card.image}
                onClick={() => apply({ flipH: !edit.flipH })} title="Flip horizontal">⇔</button>
              <button className={`${turnBtn} ${edit.flipV ? "text-foreground" : ""}`} disabled={busy || !card.image}
                onClick={() => apply({ flipV: !edit.flipV })} title="Flip vertical">⇕</button>
            </div>
            <p className="text-[10px] leading-4 text-muted-foreground/60">
              Drag canvas to pan · wheel to zoom · arrows to nudge · R rotates
            </p>
          </Panel>

          <Panel title="Light">
            <SliderRow label="Brightness" value={edit.brightness} min={0.4} max={1.8} step={0.01}
              neutral={1} disabled={busy || !card.image} onInput={(brightness) => apply({ brightness })} />
            <SliderRow label="Contrast" value={edit.contrast} min={0.4} max={1.8} step={0.01}
              neutral={1} disabled={busy || !card.image} onInput={(contrast) => apply({ contrast })} />
          </Panel>

          <Panel title="Color">
            <SliderRow label="Saturation" value={edit.saturation} min={0} max={2} step={0.01}
              neutral={1} disabled={busy || !card.image} onInput={(saturation) => apply({ saturation })} />
            <SliderRow label="Hue" value={edit.hue} min={-180} max={180} step={1} suffix="°"
              neutral={0} disabled={busy || !card.image} onInput={(hue) => apply({ hue })} />
          </Panel>

          <Panel title="Effects">
            <SliderRow label="Blur" value={edit.blur} min={0} max={14} step={0.5} suffix="px"
              neutral={0} disabled={busy || !card.image} onInput={(blur) => apply({ blur })} />
            <SliderRow label="Grayscale" value={edit.grayscale} min={0} max={1} step={0.01}
              neutral={0} disabled={busy || !card.image} onInput={(grayscale) => apply({ grayscale })} />
            <SliderRow label="Sepia" value={edit.sepia} min={0} max={1} step={0.01}
              neutral={0} disabled={busy || !card.image} onInput={(sepia) => apply({ sepia })} />
            <SliderRow label="Vignette" value={edit.vignette} min={0} max={1} step={0.01}
              neutral={0} disabled={busy || !card.image} onInput={(vignette) => apply({ vignette })} />
          </Panel>
        </aside>

        {/* stage */}
        <main className="flex min-w-0 flex-1 items-center justify-center overflow-hidden bg-muted/30 p-6">
          {card.image ? (
            <div
              className="mx-auto"
              style={{ height: "86vh", aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}`, maxWidth: "100%" }}
            >
              <canvas
                ref={stageRef}
                width={CARD_WIDTH}
                height={CARD_HEIGHT}
                onPointerDown={onPointerDown}
                className="h-full w-full rounded-lg border border-border shadow-2xl"
                style={{ cursor: edit.zoom > 1 ? "grab" : "default" }}
              />
            </div>
          ) : (
            <div className="max-w-xs rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
              No artwork yet — upload art to open the editor.
            </div>
          )}
        </main>

        {/* right rail — card + types + history */}
        <aside className="flex w-80 shrink-0 flex-col gap-3 overflow-y-auto border-l border-border p-3">
          <Panel title="Card">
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
            {!isDraft && (
              <p className="text-[10px] text-muted-foreground/60">
                Published card — reopen to edit fields. Photo edits are always live
                and become official on publish.
              </p>
            )}
          </Panel>

          <Panel title="Card types (one publish bakes all)">
            <div className="grid grid-cols-4 gap-2">
              {EDITIONS.map((edition, i) => (
                <div key={edition.id} className="space-y-1 text-center">
                  <canvas
                    ref={(el) => {
                      miniRefs.current[i] = el;
                    }}
                    width={140}
                    height={196}
                    className="w-full rounded border border-border bg-muted/40"
                  />
                  <span
                    className="block text-[9px] font-bold uppercase tracking-wider"
                    style={{ color: edition.accent }}
                  >
                    {edition.label}
                  </span>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Revision history">
            {!card.rev_id && revisions === null && (
              <p className="text-[11px] text-muted-foreground">No revisions yet.</p>
            )}
            {card.rev_id && revisions === null && (
              <Button size="sm" variant="outline" isDisabled={busy} onPress={() => void loadHistory()}>
                Load history
              </Button>
            )}
            {revisions !== null && (
              <div className="space-y-2">
                {revisions.length === 0 && (
                  <p className="text-[11px] text-muted-foreground">No revisions.</p>
                )}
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
                      {rev.edit !== null && (
                        <button
                          className="ml-auto rounded border border-border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-muted-foreground hover:bg-muted hover:text-foreground"
                          onClick={() => restoreRev(rev)}
                        >
                          Apply edits
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </aside>
      </div>
    </div>
  );
}
