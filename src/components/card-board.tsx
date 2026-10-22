"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button, Input } from "@heroui/react";
import { ToastProvider, useToast } from "@/components/toast";
import { SimpleSelect } from "@/components/simple-select";
import { Field } from "@/components/card-tile";
import { AREA_OPTIONS } from "@/lib/areas";

/**
 * Registry — a clean ledger table of the character roster. Every deep
 * operation (variants, revisions, artifacts) lives in the character folio;
 * this page only lists, filters and links.
 */

interface CardData {
  card_id: string;
  area: string;
  variant: string;
  status: "draft" | "published";
  rev_id: string | null;
  updated_at: string;
}

interface CharacterData {
  character_id: string;
  name: string;
  area: string;
  cards: CardData[];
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

function Registry() {
  const toast = useToast();
  const [characters, setCharacters] = useState<CharacterData[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [newName, setNewName] = useState("");
  const [newArea, setNewArea] = useState("Music");
  const [adding, setAdding] = useState(false);
  const [variantFor, setVariantFor] = useState<string | null>(null);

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
    setAdding(true);
    try {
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
      toast.success(`${name} added to the registry`);
      void load();
    } finally {
      setAdding(false);
    }
  }

  async function addVariant(character: CharacterData, variant: string) {
    const res = await fetch("/api/cards", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        character_id: character.character_id,
        variant: variant || "Base",
        area: character.area,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(data.error ?? "Failed to open variant");
      return;
    }
    toast.success(`Draft variant opened: ${data.card_id}`);
    void load();
  }

  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const filtered = q
      ? characters.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.character_id.includes(q) ||
            c.area.toLowerCase().includes(q)
        )
      : characters;
    return [...filtered].sort((a, b) => {
      const latest = (c: CharacterData) =>
        c.cards.reduce((acc, k) => (k.updated_at > acc ? k.updated_at : acc), c.cards[0]?.updated_at ?? "");
      return latest(b).localeCompare(latest(a));
    });
  }, [characters, q]);

  return (
    <div className="px-5 space-y-4 pb-10 pt-5 sm:px-7">
      {/* toolbar */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex items-end gap-2 rounded-2xl border border-border bg-card/70 p-3">
          <Field label="New character">
            <Input
              aria-label="New character name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-56"
              placeholder="Name…"
              onKeyDown={(e) => {
                if (e.key === "Enter") void addCharacter();
              }}
            />
          </Field>
          <SimpleSelect
            label="Area"
            value={newArea}
            options={AREA_OPTIONS}
            onChange={setNewArea}
            className="max-w-36 w-full"
          />
          <Button size="sm" variant="primary" isDisabled={adding} onPress={() => void addCharacter()}>
            Add
          </Button>
        </div>

        <input
          aria-label="Filter registry"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by name, id, area…"
          className="ml-auto h-9 w-56 rounded-lg border border-border bg-background px-3 text-xs outline-none focus:border-foreground/30"
        />
      </div>

      {/* table */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card/70">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-border text-[9px] font-bold uppercase tracking-widest text-muted-foreground/70">
              <th className="px-4 py-2.5">Character</th>
              <th className="w-28 px-2 py-2.5">Area</th>
              <th className="px-2 py-2.5">Variants</th>
              <th className="w-32 px-2 py-2.5">Status</th>
              <th className="w-24 px-2 py-2.5">Updated</th>
              <th className="w-52 px-2 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-muted-foreground">Loading registry…</td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                  {q ? "No matches." : "Registry is empty — add a character above."}
                </td>
              </tr>
            ) : (
              rows.map((c) => {
                const published = c.cards.filter((k) => k.status === "published").length;
                const drafts = c.cards.length - published;
                const updatedAt = c.cards
                  .map((k) => k.updated_at)
                  .sort()
                  .reverse()[c.cards.length - 1] ?? "";
                const variantsChip = (
                  c.cards
                    .map((k) => k.variant)
                    .filter((v, i, arr) => arr.indexOf(v) === i)
                    .slice(0, 3)
                    .join(" · ") || "—"
                );
                return (
                  <tr key={c.character_id} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <Link href={`/character/${c.character_id}`} className="group flex items-center gap-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-bold text-foreground">
                          {c.name.charAt(0).toUpperCase()}
                        </span>
                        <span className="min-w-0 leading-tight">
                          <span className="block truncate text-[13px] font-bold group-hover:underline">
                            {c.name}
                          </span>
                          <code className="block truncate text-[9px] text-muted-foreground/60">
                            {c.character_id}
                          </code>
                        </span>
                      </Link>
                    </td>
                    <td className="px-2 py-3">
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-foreground/80">
                        {c.area}
                      </span>
                    </td>
                    <td className="truncate px-2 py-3 text-muted-foreground">{variantsChip}</td>
                    <td className="px-2 py-3">
                      <span className="flex flex-wrap gap-1">
                        {published > 0 && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400">
                            {published} published
                          </span>
                        )}
                        {drafts > 0 && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-400">
                            {drafts} draft{drafts === 1 ? "" : "s"}
                          </span>
                        )}
                        {c.cards.length === 0 && (
                          <span className="text-[10px] text-muted-foreground/60">no cards</span>
                        )}
                      </span>
                    </td>
                    <td className="px-2 py-3 text-muted-foreground">{timeAgo(updatedAt)}</td>
                    <td className="px-2 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          onPress={() =>
                            setVariantFor((prev) => (prev === c.character_id ? null : c.character_id))
                          }
                        >
                          + Variant
                        </Button>
                        <Link
                          href={`/character/${c.character_id}`}
                          className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
                        >
                          Folio ↗
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* inline variant opener */}
      {variantFor && (
        <VariantOpener
          character={rows.find((c) => c.character_id === variantFor)!}
          onOpen={(variant) => {
            const char = rows.find((c) => c.character_id === variantFor);
            setVariantFor(null);
            if (char) void addVariant(char, variant);
          }}
          onCancel={() => setVariantFor(null)}
        />
      )}
    </div>
  );
}

function VariantOpener({
  character,
  onOpen,
  onCancel,
}: {
  character: CharacterData;
  onOpen: (variant: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  return (
    <div className="fixed bottom-6 right-6 z-50 flex items-end gap-2 rounded-2xl border border-border bg-card p-3 shadow-2xl">
      <Field label={`New variant — ${character.name}`}>
        <Input
          autoFocus
          aria-label="Variant name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-56"
          placeholder="Base, Neon, Retro…"
          onKeyDown={(e) => {
            if (e.key === "Enter") onOpen(name);
            if (e.key === "Escape") onCancel();
          }}
        />
      </Field>
      <Button size="sm" variant="primary" onPress={() => onOpen(name)}>
        Open draft
      </Button>
      <Button size="sm" variant="ghost" onPress={onCancel}>
        Cancel
      </Button>
    </div>
  );
}

export default function CardBoard() {
  return (
    <ToastProvider>
      <Registry />
    </ToastProvider>
  );
}
