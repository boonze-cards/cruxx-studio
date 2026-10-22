"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Input } from "@heroui/react";
import { ToastProvider, useToast } from "@/components/toast";
import { CardTile, Field } from "@/components/card-tile";
import type { CardData } from "@/components/card-tile";
import { SimpleSelect } from "@/components/simple-select";
import { AREA_OPTIONS } from "@/lib/areas";

/**
 * Card board — the roster side of the studio.
 * One image, one imposed bar: AREA · VARIANT · EDITION. Everything else
 * (name, cardcode, art decoration) is baked into the artwork itself.
 * Deep editing (zoom/pan/filters) lives in the Studio workspace and the
 * per-character dossier lives in the Character view.
 */

interface CharacterData {
  character_id: string;
  name: string;
  area: string;
  cards: CardData[];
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
              <a
                href={`/character/${c.character_id}`}
                className="text-lg font-bold tracking-tight hover:underline"
                title="Open character dossier"
              >
                {c.name}
              </a>
              <span className="text-[11px] font-semibold text-muted-foreground">
                {c.area} · {c.cards.length} variant{c.cards.length === 1 ? "" : "s"}
              </span>
              <a
                href={`/character/${c.character_id}`}
                className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Dossier ↗
              </a>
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
              <CardTile
                key={card.card_id}
                card={card}
                onChanged={() => void load()}
                initWithName={c.name}
              />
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
