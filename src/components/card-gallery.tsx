"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  Chip,
  Input,
  Modal,
  ModalBackdrop,
  ModalBody,
  ModalCloseTrigger,
  ModalContainer,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  ModalHeading,
  Spinner,
  ToggleButton,
  useOverlayState,
} from "@heroui/react";
import {
  DEFAULT_PRINT_RARITY,
  RARITIES,
  mergeVariableValues,
  pickTemplateFor,
  resolveCard,
  SvgFactory,
  type CardTarget,
  type CharacterRecord,
  type Rarity,
  type TemplateRecord,
} from "@/lib/svgFactory";
import { RARITY_COLORS } from "@/lib/rarity";
import { previewDocument, readSvgHeight } from "@/lib/preview";
import { downloadCompiledCard } from "@/lib/exportCards";
import { useToast } from "@/components/toast";

/**
 * Card Gallery — the multi-filter live preview playground.
 *
 * Combine category / variant filters and search to flip through exactly the
 * prints you care about, all previewed at a chosen print rarity — rarity is a
 * print-time option here, not a record attribute. Cards compiled at a tier
 * prefer a frame template designed for that tier (`target_rarity`).
 */

const thumbKey = (t: CardTarget) => `${t.character.character_id}:${t.variant.variant_key}`;

interface Selection {
  search: string;
  categories: string[];
  variants: string[]; // selected variant_keys (non-base)
  scope: "all" | "base" | "extra";
}

export function CardGallery() {
  const { toast } = useToast();
  const [characters, setCharacters] = useState<CharacterRecord[]>([]);
  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [printRarity, setPrintRarity] = useState<Rarity>(DEFAULT_PRINT_RARITY);
  const [selection, setSelection] = useState<Selection>({
    search: "",
    categories: [],
    variants: [],
    scope: "all",
  });
  const [selectedTarget, setSelectedTarget] = useState<CardTarget | null>(null);
  const [downloading, setDownloading] = useState(false);

  const gridRef = useRef<HTMLDivElement>(null);
  const [colWidth, setColWidth] = useState(180);

  // Modal is mounted only while a target is open — HeroUI/react-aria portals
  // misbehave when a controlled Modal stays mounted forever (empty shell bug).
  const modalState = useOverlayState({
    isOpen: true,
    onOpenChange: (open) => {
      if (!open) setSelectedTarget(null);
    },
  });

  const load = useCallback(async () => {
    try {
      const [tRes, cRes] = await Promise.all([
        fetch("/api/templates"),
        fetch("/api/characters"),
      ]);
      if (!tRes.ok || !cRes.ok) throw new Error(`HTTP ${tRes.status} ${cRes.status}`);
      setTemplates((await tRes.json()) as TemplateRecord[]);
      setCharacters((await cRes.json()) as CharacterRecord[]);
    } catch (error) {
      toast({ title: "Failed to load gallery", description: String(error), variant: "error" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    void load();
  }, [load]);

  // Measure the actual grid column width so thumbnails always fill their cell
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const measure = () => {
      const item = grid.querySelector<HTMLElement>("[data-thumb]");
      if (item) setColWidth(item.clientWidth || 180);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(grid);
    measure();
    return () => ro.disconnect();
  }, [loading]);

  const categoryOptions = useMemo(
    () => [...new Set(characters.map((c) => c.category))].sort(),
    [characters]
  );
  const variantOptions = useMemo(
    () =>
      [
        ...new Set(
          characters.flatMap((c) => c.variants.filter((v) => v.variant_key !== "base").map((v) => v.variant_key))
        ),
      ].sort(),
    [characters]
  );

  const filtered = useMemo<CardTarget[]>(() => {
    const query = selection.search.trim().toLowerCase();
    return characters
      .filter((c) => {
        if (selection.categories.length > 0 && !selection.categories.includes(c.category)) return false;
        if (query) {
          const hay = `${c.name} ${c.character_id} ${c.category}`.toLowerCase();
          const variantHit = c.variants.some(
            (v) =>
              v.variant_name.toLowerCase().includes(query) ||
              (v.card_code ?? "").toLowerCase().includes(query)
          );
          if (!hay.includes(query) && !variantHit) return false;
        }
        return true;
      })
      .flatMap((c) =>
        c.variants
          .filter((v) => {
            if (selection.scope === "base" && v.variant_key !== "base") return false;
            if (selection.scope === "extra" && v.variant_key === "base") return false;
            if (selection.variants.length > 0 && !selection.variants.includes(v.variant_key))
              return false;
            return true;
          })
          .map((v) => ({ character: c, variant: v }))
      );
  }, [characters, selection]);

  function toggle<K extends "categories" | "variants">(
    key: K,
    value: Selection[K][number]
  ) {
    setSelection((prev) => {
      const list = prev[key] as Array<string>;
      const next = list.includes(value as never)
        ? list.filter((x) => x !== value)
        : [...list, value];
      return { ...prev, [key]: next } as Selection;
    });
  }

  const activeFilterCount =
    selection.categories.length +
    selection.variants.length +
    (selection.search ? 1 : 0) +
    (selection.scope !== "all" ? 1 : 0);

  async function downloadFromPreview(format: "svg" | "png") {
    if (!selectedTarget) return;
    const character = selectedTarget.character;
    const variant = selectedTarget.variant;
    const resolved = resolveCard(character, variant, printRarity);
    const frame = pickTemplateFor(templates, resolved.frame_target, printRarity);
    if (!frame) {
      toast({ title: "Template missing", description: resolved.frame_target, variant: "error" });
      return;
    }
    const compiled = SvgFactory.compile(
      frame.svg_content,
      character,
      variant,
      printRarity,
      mergeVariableValues(frame.variables)
    );
    const base =
      variant.variant_key === "base"
        ? character.character_id
        : `${character.character_id}_${variant.variant_key}`;
    setDownloading(true);
    try {
      await downloadCompiledCard(compiled, base, format, format === "png" ? 2 : 1);
      toast({ title: `Downloaded ${format.toUpperCase()}`, variant: "success" });
    } catch (error) {
      toast({ title: "Download failed", description: String(error), variant: "error" });
    } finally {
      setDownloading(false);
    }
  }

  if (loading) {
    return (
      <div className="grid h-96 place-items-center rounded-2xl border border-border bg-card">
        <div className="flex flex-col items-center gap-3">
          <Spinner />
          <p className="text-sm text-muted-foreground">Compiling cards…</p>
        </div>
      </div>
    );
  }

  const zoom = Math.max(0.05, colWidth / 750);

  return (
    <div className="flex flex-col gap-4">
      {/* Filter bar */}
      <div className="rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={selection.search}
            onChange={(e) => setSelection((s) => ({ ...s, search: e.target.value }))}
            placeholder="Search name, code, variant…"
            className="w-64"
            aria-label="Search cards"
          />
          {activeFilterCount > 0 && (
            <Chip variant="soft" size="sm" className="cursor-default font-mono">
              {activeFilterCount} active
            </Chip>
          )}
          {activeFilterCount > 0 && (
            <Button
              size="sm"
              variant="ghost"
              onPress={() =>
                setSelection({ search: "", categories: [], variants: [], scope: "all" })
              }
            >
              Clear all
            </Button>
          )}
        </div>

        <FilterRow label="Print rarity" hint="preview & download tier — any card, any tier">
          {RARITIES.map((rarity) => (
            <FilterChip
              key={rarity}
              active={printRarity === rarity}
              onPress={() => setPrintRarity(rarity)}
              color={RARITY_COLORS[rarity]}
              label={rarity}
            />
          ))}
        </FilterRow>

        <FilterRow label="Category">
          {categoryOptions.map((category) => (
            <FilterChip
              key={category}
              active={selection.categories.includes(category)}
              onPress={() => toggle("categories", category)}
              label={category}
            />
          ))}
        </FilterRow>

        <FilterRow label="Print scope">
          {(
            [
              ["all", "Every card"],
              ["base", "Base only"],
              ["extra", "Special variants"],
            ] as const
          ).map(([value, label]) => (
            <FilterChip
              key={value}
              active={selection.scope === value}
              onPress={() => setSelection((s) => ({ ...s, scope: value }))}
              label={label}
            />
          ))}
        </FilterRow>

        {variantOptions.length > 0 && (
          <FilterRow label="Variant">
            {variantOptions.map((key) => (
              <FilterChip
                key={key}
                active={selection.variants.includes(key)}
                onPress={() => toggle("variants", key)}
                label={key}
              />
            ))}
          </FilterRow>
        )}
      </div>

      {/* Gallery grid */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {filtered.length} card{filtered.length === 1 ? "" : "s"} shown · print rarity{" "}
            <span className="font-bold" style={{ color: RARITY_COLORS[printRarity] }}>
              {printRarity}
            </span>
          </span>
        </div>
        <div
          ref={gridRef}
          className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(150px,1fr))]"
        >
          {filtered.map((target) => {
            const resolved = resolveCard(target.character, target.variant, printRarity);
            const frame = pickTemplateFor(templates, resolved.frame_target, printRarity);
            const svg = frame?.svg_content;
            if (!svg) {
              return (
                <div
                  key={thumbKey(target)}
                  data-thumb
                  className="grid aspect-[750/1050] place-items-center rounded-lg border border-border text-[10px] text-muted-foreground"
                >
                  no frame
                </div>
              );
            }
            const compiled = SvgFactory.compile(
              svg,
              target.character,
              target.variant,
              printRarity,
              mergeVariableValues(frame?.variables)
            );
            const height = readSvgHeight(svg);
            return (
              <button
                key={thumbKey(target)}
                data-thumb
                onClick={() => setSelectedTarget(target)}
                className="group relative block overflow-hidden rounded-lg border border-border bg-muted/40 transition hover:border-ring focus-visible:outline-2 focus-visible:outline-ring"
                style={{ aspectRatio: "750 / 1050" }}
                title={`${target.character.name} · ${resolved.variant_name} (${resolved.card_code})`}
              >
                <iframe
                  title={thumbKey(target)}
                  sandbox=""
                  srcDoc={previewDocument(compiled)}
                  loading="lazy"
                  className="pointer-events-none absolute left-0 top-0 origin-top-left border-none"
                  style={{
                    width: 750,
                    height,
                    transform: `scale(${zoom})`,
                  }}
                />
                {/* hover identity strip */}
                <span className="absolute inset-x-0 bottom-0 hidden items-center justify-between gap-1 bg-overlay/90 px-1.5 py-1 text-[10px] font-bold text-foreground group-hover:flex">
                  <span className="truncate">{target.character.name}</span>
                  <span className="shrink-0 font-mono text-muted-foreground">
                    {resolved.card_code}
                  </span>
                </span>
                <span
                  aria-hidden
                  data-rarity
                  className="absolute right-1 top-1 rounded px-1 py-0.5 text-[9px] font-bold"
                  style={{
                    color: RARITY_COLORS[resolved.rarity],
                    background: `${RARITY_COLORS[resolved.rarity]}1f`,
                    border: `1px solid ${RARITY_COLORS[resolved.rarity]}55`,
                  }}
                >
                  {resolved.rarity === "MYTHIC" ? "UR" : resolved.rarity.slice(0, 3)}
                </span>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <p className="col-span-full py-16 text-center text-sm text-muted-foreground">
              Nothing matches these filters — loosen a chip or clear all.
            </p>
          )}
        </div>
      </div>

      {/* Enlarged preview modal — mounted only while open */}
      {selectedTarget && (
      <Modal state={modalState}>
        <ModalBackdrop>
          <ModalContainer placement="center" size="lg">
            <ModalDialog>
              <ModalHeader>
                <div className="min-w-0 flex-1 leading-tight">
                  <ModalHeading className="truncate text-base font-bold">
                    {selectedTarget?.character.name}
                    {" · "}
                    {selectedTarget && resolveCard(selectedTarget.character, selectedTarget.variant).variant_name}
                  </ModalHeading>
                  <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                    {selectedTarget &&
                      (() => {
                        const r = resolveCard(selectedTarget.character, selectedTarget.variant, printRarity);
                        const f = pickTemplateFor(templates, r.frame_target, printRarity);
                        return `${r.card_code} · ${r.rarity} · frame: ${f?.template_id ?? "none"}`;
                      })()}
                  </p>
                </div>
                <ModalCloseTrigger aria-label="Close preview">✕</ModalCloseTrigger>
              </ModalHeader>
              {selectedTarget && (
                <ModalBody>
                  <div
                    className="mx-auto w-full max-w-md overflow-hidden rounded-xl border border-border bg-muted/40"
                    style={{ aspectRatio: "750 / 1050" }}
                  >
                    <GalleryIframe
                      target={selectedTarget}
                      templates={templates}
                      printRarity={printRarity}
                    />
                  </div>
                </ModalBody>
              )}
              <ModalFooter>
                <Button variant="ghost" onPress={() => void downloadFromPreview("svg")} isDisabled={downloading}>
                  SVG
                </Button>
                <Button variant="primary" onPress={() => void downloadFromPreview("png")} isDisabled={downloading}>
                  {downloading ? "Rendering…" : "PNG 2×"}
                </Button>
              </ModalFooter>
            </ModalDialog>
          </ModalContainer>
        </ModalBackdrop>
      </Modal>
      )}
    </div>
  );
}

/* ---------- pieces ---------- */

function FilterRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      <span className="me-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      {hint && (
        <span className="text-[10px] text-muted-foreground/70" title={hint}>
          ⓘ
        </span>
      )}
      {children}
    </div>
  );
}

function FilterChip({
  label,
  active,
  onPress,
  color,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  color?: string;
}) {
  const style = color
    ? active
      ? { backgroundColor: color, color: "#0a0e1e", borderColor: color }
      : { color, borderColor: `${color}55`, backgroundColor: `${color}12` }
    : active
      ? { backgroundColor: "var(--accent)", color: "var(--accent-foreground)", borderColor: "var(--accent)" }
      : undefined;
  return (
    <ToggleButton
      isSelected={active}
      onChange={onPress}
      className="rounded-full border transition"
      style={style}
    >
      {label}
    </ToggleButton>
  );
}

/** Isolated iframe so each modal preview compiles once, memoized by target+tier. */
function GalleryIframe({
  target,
  templates,
  printRarity,
}: {
  target: CardTarget;
  templates: TemplateRecord[];
  printRarity: Rarity;
}) {
  const compiled = useMemo(() => {
    const resolved = resolveCard(target.character, target.variant, printRarity);
    const frame = pickTemplateFor(templates, resolved.frame_target, printRarity);
    return frame
      ? SvgFactory.compile(
          frame.svg_content,
          target.character,
          target.variant,
          printRarity,
          mergeVariableValues(frame.variables)
        )
      : "";
  }, [templates, target, printRarity]);
  return (
    <iframe
      title={thumbKey(target)}
      sandbox=""
      srcDoc={previewDocument(compiled)}
      className="h-full w-full border-none"
    />
  );
}
