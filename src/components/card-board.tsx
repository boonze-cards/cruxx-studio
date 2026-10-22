"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Input } from "@heroui/react";
import { ToastProvider, useToast } from "@/components/toast";
import { SimpleSelect } from "@/components/simple-select";
import { AREA_OPTIONS } from "@/lib/areas";
import { EDITIONS } from "@/lib/editions";
import { CARD_WIDTH, CARD_HEIGHT, barOverlaySvg } from "@/lib/cardSvg";
import { bakeEdition, sha256Hex } from "@/lib/bake";

/**
 * Card board — the roster side of the studio.
 * One image, one imposed bar: AREA · VARIANT · EDITION. Everything else
 * (name, cardcode, art decoration) is baked into the artwork itself.
 * Deep editing (zoom/pan/filters) lives in the Studio workspace.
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
  edited_image: string | null;
  edit_hash: string | null;
  updated_at: string;
}

interface CharacterData {
  character_id: string;
  name: string;
  area: string;
  cards: CardData[];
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

function CardTile({ card, onChanged }: { card: CardData; onChanged: () => void }) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(card);

  useEffect(() => {
    setDraft(card);
  }, [card]);

  const isDraft = draft.status === "draft";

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
      toast.success("Artwork uploaded");
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function publish(force: boolean) {
    setBusy(true);
    try {
      // publish bakes ALL four card types from the working image
      // (Studio's edited image when present, raw artwork otherwise)
      const working = card.edited_image
        ? `${artUrl(card.card_id)}?edited=1&v=${card.edit_hash ?? ""}`
        : artUrl(card.card_id);
      const workingHash = card.edited_image ? card.edit_hash : null;
      const artRes = await fetch(working);
      if (!artRes.ok) {
        toast.error("Artwork missing from store");
        return;
      }
      const imageHash = await sha256Hex(await artRes.arrayBuffer());

      const publishId = crypto.randomUUID();
      const cacheFree = working.includes("?") ? `${working}&t=${Date.now()}` : `${working}?t=${Date.now()}`;
      for (const edition of EDITIONS) {
        const blob = await bakeEdition(
          cacheFree,
          { area: draft.area, variant: draft.variant },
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

      const res = await fetch(`/api/cards/${card.card_id}/publish/finalize`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          publish_id: publishId,
          image_hash: imageHash,
          edit_hash: workingHash ?? undefined,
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
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Publish failed");
    } finally {
      setBusy(false);
    }
  }

  const editionMeta = EDITIONS.find((e) => e.id === draft.edition) ?? EDITIONS[0];
  const hasEdits = Boolean(draft.edit_hash);

  return (
    <div className="flex gap-5 rounded-2xl border border-border bg-card/70 p-4">
      {/* preview */}
      <div
        className="relative w-[180px] shrink-0 overflow-hidden rounded-xl border border-border bg-muted/40"
        style={{ aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}` }}
      >
        {draft.image ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`${artUrl(draft.card_id)}?v=${draft.image_hash ?? ""}`}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={barPreviewDataUri(
                draft.area,
                draft.variant,
                editionMeta.label,
                editionMeta.accent
              )}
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
          {draft.image && (
            <a
              href={`/studio/${draft.card_id}`}
              className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Studio ↗
            </a>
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
          {isDraft && !draft.image && (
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
          {isDraft && !card.rev_id && !draft.image && (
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
          {hasEdits && (
            <span className="text-[10px] text-muted-foreground/60">saved edits: active</span>
          )}
        </div>
      </div>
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
