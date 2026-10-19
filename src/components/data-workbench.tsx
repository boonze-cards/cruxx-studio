"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Button,
  Input,
  Modal,
  ModalBackdrop,
  ModalBody,
  ModalCloseTrigger,
  ModalContainer,
  ModalDialog,
  ModalHeader,
  ModalHeading,
  Tab,
  TabList,
  Tabs,
  TabListContainer,
  TabPanel,
  ToggleButton,
  useOverlayState,
} from "@heroui/react";
import { downloadBlob } from "@/lib/exportCards";
import { useToast } from "@/components/toast";

/**
 * Data Hub — the offline datasource workbench.
 *
 *  • Snapshot I/O: download a full JSON snapshot, or attach a file
 *    (studio snapshot JSON / raw SQLite dataset) and load the whole
 *    dataset in one shot (merge or replace).
 *  • Categories: manage the customizable category registry.
 */

interface ImportSummary {
  mode: "merge" | "replace";
  origin: string;
  characters_imported: number;
  variants_imported: number;
  templates_imported: number;
  categories_after: number;
  skipped: Array<{ id: string; reason: string }>;
}

interface CategoryRow {
  name: string;
  color: string;
  description: string;
  usage_count: number;
}

const NEON_SWATCHES = [
  "#22d3ee",
  "#7c6cff",
  "#a3e635",
  "#fbbf24",
  "#fb7185",
  "#e879f9",
  "#34d399",
  "#fb923c",
  "#38bdf8",
  "#ff4d6d",
];

export function DataWorkbench({
  onClose,
  onImported,
  variant = "modal",
}: {
  onClose?: () => void;
  onImported: () => void;
  /** modal (default): HeroUI dialog · page: inline panel for the admin sidebar */
  variant?: "modal" | "page";
}) {
  const { toast } = useToast();
  const [tab, setTab] = useState<"io" | "categories">("io");
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const modalState = useOverlayState({
    isOpen: true,
    onOpenChange: (open) => {
      if (!open) onClose?.();
    },
  });
  const isPage = variant === "page";

  // Categories tab
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState("#22d3ee");

  const reloadCategories = useCallback(async () => {
    try {
      const response = await fetch("/api/categories");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setCategories((await response.json()) as CategoryRow[]);
    } catch (error) {
      toast({ title: "Failed to load categories", description: String(error), variant: "error" });
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    void reloadCategories();
  }, [reloadCategories]);

  async function exportSnapshot() {
    setBusy(true);
    try {
      const response = await fetch("/api/data/export");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      downloadBlob(
        new Blob([text], { type: "application/json" }),
        `studio_snapshot_${new Date().toISOString().slice(0, 10)}.json`
      );
      toast({
        title: "Snapshot downloaded",
        description: "Full catalog + templates",
        variant: "success",
      });
    } catch (error) {
      toast({ title: "Export failed", description: String(error), variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function importFile() {
    if (!file) {
      toast({
        title: "Attach a file first",
        description: "JSON snapshot or SQLite .db",
        variant: "error",
      });
      return;
    }
    if (
      mode === "replace" &&
      !window.confirm(
        "Replace wipes the ENTIRE catalog (characters + variants) before loading the file. Continue?"
      )
    ) {
      return;
    }
    setBusy(true);
    setSummary(null);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("mode", mode);
      const response = await fetch("/api/data/import", { method: "POST", body });
      const data = (await response.json().catch(() => ({}))) as
        | ImportSummary
        | { error: string };
      if (!response.ok) {
        toast({
          title: "Import failed",
          description: (data as { error: string }).error ?? `HTTP ${response.status}`,
          variant: "error",
        });
        return;
      }
      setSummary(data as ImportSummary);
      toast({
        title: `Dataset loaded (${(data as ImportSummary).mode})`,
        description: `${(data as ImportSummary).characters_imported} characters from ${(data as ImportSummary).origin}`,
        variant: "success",
      });
      onImported();
      void reloadCategories();
    } catch (error) {
      toast({ title: "Import failed", description: String(error), variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function saveCategory(name: string, color: string) {
    const clean = name.trim();
    if (!clean) return;
    try {
      const response = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: clean, color }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
      toast({ title: `Category "${clean}" saved`, variant: "success" });
      setNewName("");
      await reloadCategories();
    } catch (error) {
      toast({ title: "Save failed", description: String(error), variant: "error" });
    }
  }

  async function updateColor(category: CategoryRow, color: string) {
    try {
      await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: category.name,
          color,
          description: category.description,
        }),
      });
      await reloadCategories();
    } catch (error) {
      toast({ title: "Color update failed", description: String(error), variant: "error" });
    }
  }

  async function deleteCategory(category: CategoryRow) {
    const note =
      category.usage_count > 0
        ? ` ${category.usage_count} character(s) still reference the name — they keep it; only the registry entry is removed.`
        : "";
    if (!window.confirm(`Remove "${category.name}" from the registry?${note}`)) return;
    try {
      const response = await fetch(
        `/api/categories?name=${encodeURIComponent(category.name)}`,
        { method: "DELETE" }
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await reloadCategories();
    } catch (error) {
      toast({ title: "Delete failed", description: String(error), variant: "error" });
    }
  }

  const content = (
              <Tabs
                aria-label="Data Hub sections"
                selectedKey={tab}
                onSelectionChange={(key) => setTab(key as "io" | "categories")}
              >
                <TabListContainer className="rounded-2xl border border-border bg-muted/40">
                  <TabList aria-label="Data Hub sections">
                    <Tab id="io" className="rounded-xl px-3 py-1.5 text-xs font-semibold">
                      Snapshot I/O
                    </Tab>
                    <Tab
                      id="categories"
                      className="rounded-xl px-3 py-1.5 text-xs font-semibold"
                    >
                      Categories ({categories.length})
                    </Tab>
                  </TabList>
                </TabListContainer>

                {/* ---------- Snapshot I/O ---------- */}
                <TabPanel id="io">
                  <div className="flex flex-col gap-5 pt-4">
                    {/* Export */}
                    <section className="rounded-xl border border-border p-4">
                      <h3 className="text-sm font-semibold">Export snapshot</h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        One JSON file with every character, all variants, templates and the
                        category registry. Re-importable — a portable backup of the studio.
                      </p>
                      <Button
                        variant="primary"
                        size="sm"
                        className="mt-3"
                        onPress={() => void exportSnapshot()}
                        isDisabled={busy}
                      >
                        {busy ? "Working…" : "Download snapshot JSON"}
                      </Button>
                    </section>

                    {/* Import */}
                    <section className="rounded-xl border border-border p-4">
                      <h3 className="text-sm font-semibold">Load a dataset file</h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Attach a <span className="font-mono">.json</span> snapshot (from this
                        export or hand-edited), a one-row-per-character JSON array, or a raw{" "}
                        <span className="font-mono">.db / .sqlite</span> file (e.g. the
                        bot&apos;s dataset with a <span className="font-mono">characters</span>{" "}
                        table — variants and templates are carried over when present).
                      </p>

                      <div
                        onClick={() => fileInputRef.current?.click()}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOver(true);
                        }}
                        onDragLeave={() => setDragOver(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOver(false);
                          const dropped = e.dataTransfer.files?.[0];
                          if (dropped) {
                            setFile(dropped);
                            setSummary(null);
                          }
                        }}
                        className={`mt-3 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed px-4 py-6 text-center transition ${
                          dragOver
                            ? "border-ring bg-ring/10"
                            : "border-border hover:border-ring/60 hover:bg-muted/40"
                        }`}
                      >
                        <svg
                          className="h-6 w-6 text-muted-foreground"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M12 3v12m0-12 4 4m-4-4-4 4" />
                          <path d="M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4" />
                        </svg>
                        {file ? (
                          <>
                            <span className="text-sm font-semibold">{file.name}</span>
                            <span className="text-[11px] text-muted-foreground">
                              {(file.size / 1024).toFixed(1)} KB · click to change
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-sm font-medium">
                              Drop a file here or click to browse
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              max 64 MB · .json · .db · .sqlite
                            </span>
                          </>
                        )}
                      </div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".json,.db,.sqlite,.sqlite3,application/json,application/octet-stream"
                        className="hidden"
                        onChange={(e) => {
                          const picked = e.target.files?.[0] ?? null;
                          setFile(picked);
                          setSummary(null);
                          e.target.value = "";
                        }}
                      />

                      {/* mode selector */}
                      <div className="mt-3 flex gap-2 text-xs">
                        {(
                          [
                            ["merge", "Merge", "upsert over existing data"],
                            ["replace", "Replace", "wipe catalog first"],
                          ] as const
                        ).map(([value, label, hint]) => (
                          <ToggleButton
                            key={value}
                            isSelected={mode === value}
                            onChange={() => setMode(value)}
                            className="flex-1 self-start rounded-lg border p-3 text-left"
                          >
                            <span
                              className={`block font-semibold ${
                                mode === value ? "text-ring" : ""
                              }`}
                            >
                              {label}
                            </span>
                            <span className="block text-[11px] font-normal text-muted-foreground">
                              {hint}
                            </span>
                          </ToggleButton>
                        ))}
                      </div>

                      <Button
                        variant="primary"
                        className="mt-3 w-full"
                        onPress={() => void importFile()}
                        isDisabled={busy || !file}
                      >
                        {busy ? "Loading dataset…" : `Load dataset (${mode})`}
                      </Button>
                    </section>

                    {/* Result */}
                    {summary && (
                      <section className="rounded-xl border border-success/40 bg-success/10 p-4 text-sm">
                        <h3 className="font-semibold text-success">
                          Loaded {summary.characters_imported} character(s) ·{" "}
                          {summary.variants_imported} variant(s)
                          {summary.templates_imported > 0 &&
                            ` · ${summary.templates_imported} template(s)`}
                        </h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Source: {summary.origin} · mode: {summary.mode} · categories in
                          registry: {summary.categories_after}
                        </p>
                        {summary.skipped.length > 0 && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-xs font-medium">
                              {summary.skipped.length} note(s) during load
                            </summary>
                            <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto text-[11px] text-muted-foreground">
                              {summary.skipped.map((item, i) => (
                                <li key={`${item.id}:${i}`} className="font-mono">
                                  {item.id}: {item.reason}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </section>
                    )}
                  </div>
                </TabPanel>

                {/* ---------- Categories ---------- */}
                <TabPanel id="categories">
                  <div className="flex flex-col gap-4 pt-4">
                    {/* Create */}
                    <div className="rounded-xl border border-border p-4">
                      <h3 className="text-sm font-semibold">New category</h3>
                      <div className="mt-2 flex items-center gap-2">
                        <Input
                          value={newName}
                          onChange={(e) => setNewName(e.target.value)}
                          placeholder="e.g. Esports"
                          className="flex-1"
                          aria-label="New category name"
                        />
                        <div className="flex gap-1">
                          {NEON_SWATCHES.map((color) => (
                            <button
                              key={color}
                              onClick={() => setNewColor(color)}
                              title={color}
                              className={`h-6 w-6 rounded-full border-2 transition ${
                                newColor === color
                                  ? "border-foreground"
                                  : "border-transparent hover:scale-110"
                              }`}
                              style={{ backgroundColor: color }}
                            />
                          ))}
                        </div>
                        <input
                          type="color"
                          value={newColor}
                          onChange={(e) => setNewColor(e.target.value)}
                          className="h-9 w-9 cursor-pointer rounded-lg border border-border bg-card"
                          title="Custom color"
                        />
                      </div>
                      <Button
                        variant="primary"
                        size="sm"
                        className="mt-3"
                        onPress={() => void saveCategory(newName, newColor)}
                        isDisabled={!newName.trim()}
                      >
                        Add category
                      </Button>
                    </div>

                    {/* Registry list */}
                    <div className="overflow-hidden rounded-xl border border-border">
                      {categories.length === 0 && (
                        <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                          Registry is empty — categories are also auto-created when a
                          character references a new one.
                        </p>
                      )}
                      {categories.map((category) => (
                        <div
                          key={category.name}
                          className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-b-0"
                        >
                          <span
                            className="h-3.5 w-3.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor: category.color,
                              boxShadow: `0 0 8px ${category.color}`,
                            }}
                          />
                          <div className="min-w-0 flex-1 leading-tight">
                            <span className="block truncate text-sm font-medium">
                              {category.name}
                            </span>
                            <span className="font-mono text-[10px] text-muted-foreground">
                              {category.color} · {category.usage_count} character(s)
                            </span>
                          </div>
                          <input
                            type="color"
                            value={
                              /^#[0-9a-fA-F]{6}$/.test(category.color)
                                ? category.color
                                : "#22d3ee"
                            }
                            onChange={(e) => void updateColor(category, e.target.value)}
                            className="h-7 w-7 shrink-0 cursor-pointer rounded-lg border border-border bg-card"
                            title="Change color"
                          />
                          <Button
                            size="sm"
                            variant="danger-soft"
                            onPress={() => void deleteCategory(category)}
                            className="min-w-0 px-2"
                          >
                            ✕
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                </TabPanel>
              </Tabs>
  );

  if (isPage) {
    return (
      <div className="flex flex-col gap-4">
        <div className="rounded-2xl border border-border bg-card px-5 py-4">
          <h2 className="text-lg font-bold tracking-tight">Data Hub</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Offline datasource · snapshot roundtrip · SQLite dataset loader
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">{content}</div>
      </div>
    );
  }

  return (
    <Modal state={modalState}>
      <ModalBackdrop>
        <ModalContainer placement="center" size="lg">
          <ModalDialog>
            <ModalHeader>
              <div className="min-w-0 flex-1 leading-tight">
                <ModalHeading className="text-base font-bold">Data Hub</ModalHeading>
                <p className="text-xs text-muted-foreground">
                  Offline datasource · snapshot roundtrip · SQLite dataset loader
                </p>
              </div>
              <ModalCloseTrigger aria-label="Close">✕</ModalCloseTrigger>
            </ModalHeader>
            <ModalBody>{content}</ModalBody>
          </ModalDialog>
        </ModalContainer>
      </ModalBackdrop>
    </Modal>
  );
}
