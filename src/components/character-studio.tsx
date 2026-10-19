"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Input } from "@heroui/react";
import { parseCsv, serializeCsv } from "@/lib/csv";
import { downloadBlob } from "@/lib/exportCards";
import {
  resolveCard,
  type CharacterRecord,
  type CardTarget,
  type TemplateRecord,
  type VariantRecord,
} from "@/lib/svgFactory";
import { HeroSelect } from "@/components/hero-select";
import { CharacterModal } from "@/components/character-modal";
import { VariantModal } from "@/components/variant-modal";
import { DataWorkbench } from "@/components/data-workbench";
import { CardPreviewModal } from "@/components/card-preview-modal";
import { useToast } from "@/components/toast";

type SortKey = "name" | "character_id" | "category" | "variants";

const FALLBACK_AVATAR =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">` +
      `<rect width="40" height="40" fill="#171719"/>` +
      `<circle cx="20" cy="16" r="7" fill="#3f3f46"/>` +
      `<path d="M8 34c0-6.6 5.4-12 12-12s12 5.4 12 12" fill="#3f3f46"/>` +
      `</svg>`
  );

export function CharacterStudio() {
  const { toast } = useToast();
  const [characters, setCharacters] = useState<CharacterRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [characterModal, setCharacterModal] = useState<
    { mode: "create" } | { mode: "edit"; character: CharacterRecord } | null
  >(null);
  const [variantModal, setVariantModal] = useState<
    | { character: CharacterRecord; initial: VariantRecord | null }
    | null
  >(null);
  const [dataHubOpen, setDataHubOpen] = useState(false);
  const [categoryRegistry, setCategoryRegistry] = useState<
    Map<string, string>
  >(new Map());
  const [previewTarget, setPreviewTarget] = useState<CardTarget | null>(null);
  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/characters");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as CharacterRecord[];
      setCharacters(data);
      if (data.length > 0) {
        setExpanded(new Set());
      }
    } catch (error) {
      toast({ title: "Failed to load characters", description: String(error), variant: "error" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    void reload();
  }, [reload]);

  const reloadCategories = useCallback(async () => {
    try {
      const response = await fetch("/api/categories");
      if (!response.ok) return;
      const data = (await response.json()) as Array<{ name: string; color: string }>;
      setCategoryRegistry(new Map(data.map((c) => [c.name, c.color])));
    } catch {
      // Registry is cosmetic — the grid works without it.
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    void reloadCategories();
  }, [reloadCategories]);

  const categories = useMemo(
    () =>
      [...new Set([...categoryRegistry.keys(), ...characters.map((c) => c.category)])].sort(),
    [categoryRegistry, characters]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = characters.filter((c) => {
      if (categoryFilter !== "ALL" && c.category !== categoryFilter) return false;
      if (!query) return true;
      return (
        c.name.toLowerCase().includes(query) ||
        c.character_id.toLowerCase().includes(query) ||
        c.category.toLowerCase().includes(query) ||
        c.tags.toLowerCase().includes(query) ||
        c.variants.some(
          (v) =>
            v.variant_name.toLowerCase().includes(query) ||
            (v.card_code ?? "").toLowerCase().includes(query)
        )
      );
    });

    const dir = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortKey === "variants") return (a.variants.length - b.variants.length) * dir;
      const av = a[sortKey];
      const bv = b[sortKey];
      return String(av).localeCompare(String(bv), undefined, { numeric: true }) * dir;
    });
  }, [characters, search, categoryFilter, sortKey, sortDir]);

  function toggleExpansion(characterId: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(characterId)) next.delete(characterId);
      else next.add(characterId);
      return next;
    });
  }

  function toggleSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "name" ? "asc" : "desc");
    }
  }

  /** Fetches the frame templates once, right before the first card preview. */
  async function openCardPreview(target: CardTarget) {
    if (templates.length === 0) {
      try {
        const response = await fetch("/api/templates");
        if (response.ok) {
          const list = (await response.json()) as TemplateRecord[];
          setTemplates(list);
        }
      } catch {
        // Preview still opens; the modal explains a missing template.
      }
    }
    setPreviewTarget(target);
  }

  async function handleDeleteCharacter(character: CharacterRecord) {
    const count = character.variants.length;
    if (
      !window.confirm(
        `Delete "${character.name}" and all ${count} card variant(s)? This cannot be undone.`
      )
    )
      return;
    setBusy(true);
    try {
      const response = await fetch(
        `/api/characters?character_id=${encodeURIComponent(character.character_id)}`,
        { method: "DELETE" }
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      toast({ title: "Character deleted", description: character.name, variant: "success" });
      await reload();
    } catch (error) {
      toast({ title: "Delete failed", description: String(error), variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteVariant(
    character: CharacterRecord,
    variant: VariantRecord
  ) {
    if (
      !window.confirm(
        `Delete variant "${variant.variant_name}" (${variant.card_code ?? variant.variant_key}) from ${character.name}?`
      )
    )
      return;
    setBusy(true);
    try {
      const response = await fetch(
        `/api/variants?character_id=${encodeURIComponent(character.character_id)}&variant_key=${encodeURIComponent(variant.variant_key)}`,
        { method: "DELETE" }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
      toast({
        title: "Variant deleted",
        description: `${character.name} · ${variant.variant_name}`,
        variant: "success",
      });
      await reload();
    } catch (error) {
      toast({ title: "Delete failed", description: String(error), variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function importCsv(file: File) {
    setBusy(true);
    try {
      const text = await file.text();
      const { characters: parsed, errors } = parseCsv(text);
      if (parsed.length === 0) {
        toast({
          title: "Nothing to import",
          description: errors[0] ?? "No valid rows found",
          variant: "error",
        });
        return;
      }
      let ok = 0;
      const failures: string[] = [];
      for (const character of parsed) {
        // 1. upsert identity (stats fields default to 0 — volatile, not managed via CSV)
        const characterResponse = await fetch("/api/characters", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            character_id: character.character_id,
            name: character.name,
            category: character.category,
            tags: character.tags,
            image_url: character.image_url,
            frame_variant: character.frame_variant,
            attack: character.attack,
            defense: character.defense,
            health: character.health,
            wishlist_count: character.wishlist_count,
          }),
        });
        if (!characterResponse.ok) {
          failures.push(character.character_id);
          continue;
        }
        ok++;
        // 2. upsert each variant
        for (const variant of character.variants) {
          await fetch("/api/variants", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(variant),
          });
        }
      }
      toast({
        title: `Imported ${ok}/${parsed.length} character(s)`,
        description:
          failures.length > 0
            ? `Failed: ${failures.join(", ")}${errors.length ? ` • ${errors.length} parse note(s)` : ""}`
            : errors.length
              ? errors[0]
              : undefined,
        variant: failures.length > 0 ? "error" : "success",
      });
      await reload();
    } catch (error) {
      toast({ title: "Import failed", description: String(error), variant: "error" });
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function exportJson() {
    downloadBlob(
      new Blob(
        [JSON.stringify(characters.map(({ variants, ...rest }) => ({
          ...rest,
          tags: parseTags(rest.tags),
          variant_count: variants.length,
          variants,
        })), null, 2)],
        { type: "application/json" }
      ),
      `characters_${Date.now()}.json`
    );
  }

  function exportCsv() {
    downloadBlob(
      new Blob([serializeCsv(characters)], { type: "text/csv;charset=utf-8" }),
      `character_variants_${Date.now()}.csv`
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Stat strip — screenshot-style overview cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Characters"
          value={characters.length}
          caption="in the roster"
          icon={
            <>
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </>
          }
        />
        <StatCard
          label="Card Variants"
          value={characters.reduce((sum, c) => sum + c.variants.length, 0)}
          caption="printable face tokens"
          icon={
            <>
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <path d="m21 15-5-5L5 21" />
            </>
          }
        />
        <StatCard
          label="Categories"
          value={categories.length}
          caption="registry entries"
          icon={
            <>
              <ellipse cx="12" cy="5" rx="9" ry="3" />
              <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
              <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
            </>
          }
        />
        <StatCard
          label="Frame Templates"
          value={templates.length}
          caption="SVG factory presets"
          icon={
            <>
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M7 9h10M7 13h6" />
            </>
          }
        />
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Search characters"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, ID, variant, card code…"
          className="w-72"
        />

        <HeroSelect
          ariaLabel="Category filter"
          value={categoryFilter}
          onChange={(v) => setCategoryFilter(v)}
          options={[
            { id: "ALL", label: "All categories" },
            ...categories.map((c) => ({ id: c, label: c })),
          ]}
        />

        <div className="ms-auto flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && void importCsv(e.target.files[0])}
          />
          <Button variant="ghost" onPress={() => fileInputRef.current?.click()} isDisabled={busy}>
            Import CSV
          </Button>
          <Button variant="ghost" onPress={exportCsv}>
            Export CSV
          </Button>
          <Button variant="ghost" onPress={exportJson}>
            Export JSON
          </Button>
          <Button variant="outline" onPress={() => setDataHubOpen(true)}>
            ⚡ Data Hub
          </Button>
          <Button variant="primary" onPress={() => setCharacterModal({ mode: "create" })}>
            + New Character
          </Button>
        </div>
      </div>

      {/* Hierarchical grid: character rows → variant sub-rows */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="max-h-[calc(100vh-320px)] overflow-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur">
              <tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                <Th sortKey="name" sortKeyActive={sortKey} dir={sortDir} onClick={toggleSort}>
                  Character
                </Th>
                <Th sortKey="variants" sortKeyActive={sortKey} dir={sortDir} onClick={toggleSort}>
                  Variants
                </Th>
                <Th>Tags</Th>
                <Th>Card Code / Edition</Th>
                <Th>Frame</Th>
                <Th align="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody>
              {loading &&
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-t border-border">
                    <td colSpan={6} className="px-4 py-4">
                      <div className="h-5 w-full animate-pulse rounded bg-muted" />
                    </td>
                  </tr>
                ))}

              {filtered.flatMap((character) => {
                const isOpen = expanded.has(character.character_id);
                const rows = [
                  <CharacterRow
                    key={character.character_id}
                    character={character}
                    expanded={isOpen}
                    onToggle={() => toggleExpansion(character.character_id)}
                    onEdit={() => setCharacterModal({ mode: "edit", character })}
                    onDelete={() => void handleDeleteCharacter(character)}
                    onAddVariant={() =>
                      setVariantModal({ character, initial: null })
                    }
                    onPreview={() => {
                      const base =
                        character.variants.find((v) => v.variant_key === "base") ??
                        character.variants[0];
                      if (base) void openCardPreview({ character, variant: base });
                    }}
                  />,
                ];
                if (isOpen) {
                  rows.push(
                    ...character.variants.map((variant) => (
                      <VariantRow
                        key={`${character.character_id}:${variant.variant_key}`}
                        character={character}
                        variant={variant}
                        onEdit={() =>
                          setVariantModal({ character, initial: variant })
                        }
                        onDelete={() =>
                          void handleDeleteVariant(character, variant)
                        }
                        onPreview={() =>
                          void openCardPreview({ character, variant })
                        }
                      />
                    )),
                    <tr key={`${character.character_id}:spacer`} className="border-t border-border/60">
                      <td colSpan={6} className="h-1.5 bg-muted/40 px-4 py-0.5" />
                    </tr>
                  );
                }
                return rows;
              })}

              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center">
                    <p className="font-semibold text-muted-foreground">
                      No characters match your filters
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Adjust the search or category chips, or create a new character.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
          <span>
            {filtered.length} of {characters.length} characters ·{" "}
            {characters.reduce((sum, c) => sum + c.variants.length, 0)} card variants
          </span>
          <span className="font-mono">Turso/libSQL · characters + character_variants</span>
        </div>
      </div>

      {dataHubOpen && (
        <DataWorkbench
          onClose={() => setDataHubOpen(false)}
          onImported={() => {
            void reload();
            void reloadCategories();
          }}
        />
      )}

      {previewTarget && (
        <CardPreviewModal
          target={previewTarget}
          templates={templates}
          onClose={() => setPreviewTarget(null)}
        />
      )}

      {characterModal && (
        <CharacterModal
          initial={characterModal.mode === "edit" ? characterModal.character : null}
          onClose={() => setCharacterModal(null)}
          onSaved={() => {
            setCharacterModal(null);
            void reload();
          }}
        />
      )}

      {variantModal && (
        <VariantModal
          character={variantModal.character}
          initial={variantModal.initial}
          onClose={() => setVariantModal(null)}
          onSaved={() => {
            setVariantModal(null);
            void reload();
          }}
        />
      )}
    </div>
  );
}

/* ---------- rows ---------- */

function CharacterRow({
  character,
  expanded,
  onToggle,
  onEdit,
  onDelete,
  onAddVariant,
  onPreview,
}: {
  character: CharacterRecord;
  expanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onAddVariant: () => void;
  onPreview: () => void;
}) {
  return (
    <tr className="group border-t border-border font-semibold transition hover:bg-muted/50">
      <td className="px-4 py-2.5">
        <div className="flex items-center gap-3">
          <button
            onClick={onToggle}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border text-[10px] text-muted-foreground transition hover:text-foreground"
            title={expanded ? "Collapse variants" : "Expand variants"}
          >
            {expanded ? "▾" : "▸"}
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={character.image_url || FALLBACK_AVATAR}
            alt=""
            loading="lazy"
            onError={(e) => {
              e.currentTarget.src = FALLBACK_AVATAR;
            }}
            className="h-10 w-10 shrink-0 rounded-lg border border-border object-cover"
          />
          <div className="min-w-0 leading-tight">
            <button onClick={onEdit} className="block max-w-52 truncate hover:text-primary" title={character.name}>
              {character.name}
            </button>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-normal text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60" />
              {character.category}
            </span>
          </div>
        </div>
      </td>
      <td className="px-4 py-2.5">
        <button
          onClick={onToggle}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition hover:text-foreground"
        >
          <span className="font-mono font-bold text-foreground">
            {character.variants.length}
          </span>
          {character.variants.length === 1 ? "variant" : "variants"}
        </button>
      </td>
      <td className="px-4 py-2.5">
        <div className="flex max-w-44 flex-wrap gap-1">
          {parseTags(character.tags).slice(0, 3).map((tag) => (
            <span
              key={tag}
              className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
            >
              {tag}
            </span>
          ))}
          {parseTags(character.tags).length > 3 && (
            <span className="rounded-md border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">
              +{parseTags(character.tags).length - 3}
            </span>
          )}
        </div>
      </td>
      <td className="px-4 py-2.5">
        <div className="flex items-center gap-1.5 font-mono text-[11px] normal-case text-muted-foreground">
          <span className="text-foreground/80">{character.variants[0]?.card_code ?? "—"}</span>
          {character.variants.length > 1 && (
            <span className="rounded bg-muted px-1 text-[9px]">
              → {character.variants[character.variants.length - 1]?.card_code}
            </span>
          )}
        </div>
      </td>
      <td className="px-4 py-2.5 font-mono text-[11px] font-normal text-muted-foreground">
        {character.frame_variant || "—"}
      </td>
      <td className="px-4 py-2.5 text-right">
        <div className="flex justify-end gap-1 opacity-0 transition group-hover:opacity-100">
          <button
            onClick={onAddVariant}
            title="+ Variant"
            className="rounded-lg border border-border bg-card px-2 py-1.5 text-[10px] font-bold uppercase tracking-wide text-primary transition hover:bg-ring/10"
          >
            + Variant
          </button>
          <IconAction title="Preview base card" onClick={onPreview} eye />
          <IconAction title="Edit character" onClick={onEdit} path="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4Z" />
          <IconAction title="Delete character" danger onClick={onDelete} path="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
        </div>
      </td>
    </tr>
  );
}

function VariantRow({
  character,
  variant,
  onEdit,
  onDelete,
  onPreview,
}: {
  character: CharacterRecord;
  variant: VariantRecord;
  onEdit: () => void;
  onDelete: () => void;
  onPreview: () => void;
}) {
  const resolved = resolveCard(character, variant);
  const frameOverridden = variant.frame_variant !== null;
  const image = variant.image_url ?? character.image_url;

  return (
    <tr className="border-t border-border/60 bg-muted/20 text-[13px] font-normal transition hover:bg-muted/35">
      <td className="py-2 pe-4 ps-16">
        <div className="flex items-center gap-3">
          {resolved.card_code && (
            <span className="rounded-md bg-card px-2 py-1 font-mono text-[10px] text-muted-foreground shadow-sm">
              {resolved.card_code}
            </span>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={image || FALLBACK_AVATAR}
            alt=""
            loading="lazy"
            onError={(e) => {
              e.currentTarget.src = FALLBACK_AVATAR;
            }}
            className="h-9 w-9 shrink-0 rounded-md border border-border object-cover"
          />
          <div className="min-w-0 leading-tight">
            <button onClick={onEdit} className="block max-w-44 truncate font-medium hover:text-primary" title={variant.variant_name}>
              {variant.variant_name}
            </button>
            <span className="font-mono text-[10px] text-muted-foreground">
              {variant.variant_key}
            </span>
          </div>
        </div>
      </td>
      <td className="px-4 py-2 text-[11px] text-muted-foreground">
        <span className="font-mono text-foreground/80">{resolved.card_code}</span>
        <span className="ms-2 font-mono">#{resolved.edition}</span>
      </td>
      <td colSpan={2} className="px-4 py-2">
        <div className="truncate font-mono text-[11px] text-muted-foreground">
          {resolved.frame_target}
          {frameOverridden && <span className="ms-1 text-[9px] text-primary">OVR</span>}
        </div>
      </td>
      <td colSpan={2} className="px-4 pe-4 py-2 text-right">
        <div className="flex justify-end gap-1">
          {variant.variant_key !== "base" && (
            <IconAction
              title="Delete variant"
              danger
              onClick={onDelete}
              path="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
            />
          )}
          <IconAction
            title="Preview this card"
            onClick={onPreview}
            eye
          />
          <IconAction
            title="Edit variant"
            onClick={onEdit}
            path="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4Z"
          />
        </div>
      </td>
    </tr>
  );
}

/* ---------- shared building blocks ---------- */

function Th({
  children,
  sortKey,
  sortKeyActive,
  dir,
  onClick,
  align,
}: {
  children: React.ReactNode;
  sortKey?: SortKey;
  sortKeyActive?: SortKey;
  dir?: "asc" | "desc";
  onClick?: (key: SortKey) => void;
  align?: string;
}) {
  const sortable = Boolean(sortKey);
  return (
    <th className={`px-4 py-3 font-semibold ${align ?? ""}`}>
      {sortable ? (
        <button
          onClick={() => onClick?.(sortKey!)}
          className="inline-flex items-center gap-1 hover:text-foreground"
        >
          {children}
          <span className={sortKeyActive === sortKey ? "opacity-100" : "opacity-0"}>
            {dir === "asc" ? "▲" : "▼"}
          </span>
        </button>
      ) : (
        children
      )}
    </th>
  );
}

function IconAction({
  title,
  onClick,
  path,
  danger,
  eye,
}: {
  title: string;
  onClick: () => void;
  path?: string;
  danger?: boolean;
  eye?: boolean;
}) {
  return (
    <button
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`rounded-lg border border-border bg-card p-1.5 transition hover:bg-muted ${
        danger ? "hover:text-destructive" : "hover:text-ring"
      }`}
    >
      {eye ? (
        <svg
          className="h-3.5 w-3.5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      ) : (
        <svg
          className="h-3.5 w-3.5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={path} />
        </svg>
      )}
    </button>
  );
}

function parseTags(tags: string): string[] {
  try {
    const parsed = JSON.parse(tags || "[]");
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/** Overview stat card — icon chip + label up top, big tabular number below. */
function StatCard({
  label,
  value,
  caption,
  icon,
}: {
  label: string;
  value: number;
  caption: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/60 text-muted-foreground">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4"
          >
            {icon}
          </svg>
        </span>
        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-muted-foreground">
          {label}
        </span>
      </div>
      <p className="mt-2.5 text-2xl font-bold tabular-nums tracking-tight">{value}</p>
      <p className="text-[11px] text-muted-foreground">{caption}</p>
    </div>
  );
}
