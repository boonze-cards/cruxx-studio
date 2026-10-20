"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button, Input } from "@heroui/react";
import {
  DEFAULT_PRINT_RARITY,
  RARITIES,
  THEME_VARIABLES,
  VARIABLE_KEY_RE,
  SvgFactory,
  TOKENS,
  mergeVariableValues,
  resolveCard,
  type CardTarget,
  type Rarity,
  type TemplateRecord,
  type TemplateVariable,
} from "@/lib/svgFactory";
import { SHOWCASE_SVG, SHOWCASE_VARIABLES } from "@/lib/showcaseSvg";
import { downloadCompiledCard } from "@/lib/exportCards";
import { previewDocument, readSvgHeight } from "@/lib/preview";
import { ExportDialog } from "@/components/export-dialog";
import { HeroSelect } from "@/components/hero-select";
import { useToast } from "@/components/toast";
import { RARITY_COLORS } from "@/lib/rarity";
import type { CharacterRecord } from "@/lib/svgFactory";

interface Draft {
  template_id: string;
  name: string;
  description: string;
  target_rarity: string;
  viewbox: string;
  /** The template's own token schema: custom texts + theme colors */
  variables: TemplateVariable[];
  svg_content: string;
}

const emptyDraft: Draft = {
  template_id: "",
  name: "",
  description: "",
  target_rarity: "ALL",
  viewbox: "0 0 750 1050",
  variables: SHOWCASE_VARIABLES,
  svg_content: SHOWCASE_SVG,
};

/** Ready-made palettes for the theme color variables (name → defaults). */
const THEME_PRESETS: Array<{ id: string; colors: Record<string, string> }> = [
  { id: "Mono Dark", colors: {} }, // factory defaults (strict B&W)
  { id: "Mono Light", colors: { THEME_BODY_DEEP: "#f4f5f7", THEME_BODY: "#e3e5ea", THEME_HUD: "#cdd1d8", THEME_EDGE: "#17181c" } },
  { id: "Ash", colors: { THEME_BODY_DEEP: "#0f1315", THEME_BODY: "#181d20", THEME_HUD: "#242a2e", THEME_EDGE: "#ccd2d6" } },
  { id: "Blood Moon", colors: { THEME_BODY_DEEP: "#190509", THEME_BODY: "#250a12", THEME_HUD: "#3d1220", THEME_EDGE: "#f2a7b6" } },
  { id: "Deep Sea", colors: { THEME_BODY_DEEP: "#031119", THEME_BODY: "#062233", THEME_HUD: "#0d3553", THEME_EDGE: "#a6d4ff" } },
  { id: "Void Gold", colors: { THEME_BODY_DEEP: "#0a0802", THEME_BODY: "#151004", THEME_HUD: "#2c2209", THEME_EDGE: "#ffdf8a" } },
  { id: "Matrix", colors: { THEME_BODY_DEEP: "#00120a", THEME_BODY: "#05200f", THEME_HUD: "#0b3620", THEME_EDGE: "#7dffae" } },
];

const targetKey = (t: CardTarget) => `${t.character.character_id}:${t.variant.variant_key}`;

export function SvgStudio() {
  const { toast } = useToast();
  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [characters, setCharacters] = useState<CharacterRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewKey, setPreviewKey] = useState<string>("");
  const [zoom, setZoom] = useState(0.5);
  /** Live per-print overrides for custom variables (defaults come from schema) */
  const [varOverrides, setVarOverrides] = useState<Record<string, string>>({});
  const [printRarity, setPrintRarity] = useState<Rarity>(DEFAULT_PRINT_RARITY);
  const [exportOpen, setExportOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async (opts?: { autoSelect?: boolean }) => {
    try {
      const [tRes, cRes] = await Promise.all([
        fetch("/api/templates"),
        fetch("/api/characters"),
      ]);
      if (!tRes.ok || !cRes.ok) throw new Error("Failed to fetch studio data");
      const templatesData = (await tRes.json()) as TemplateRecord[];
      const charactersData = (await cRes.json()) as CharacterRecord[];
      setTemplates(templatesData);
      setCharacters(charactersData);
      if (opts?.autoSelect && templatesData.length > 0 && !selectedId) {
        setSelectedId(templatesData[0].template_id);
        setDraft(toDraft(templatesData[0]));
      }
    } catch (error) {
      toast({
        title: "Failed to load studio",
        description: String(error),
        variant: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [toast, selectedId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    void load({ autoSelect: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per mount
  }, []);

  /** All printable (character × variant) targets, flattened */
  const targets = useMemo<CardTarget[]>(
    () =>
      characters.flatMap((character) =>
        character.variants.map((variant) => ({ character, variant }))
      ),
    [characters]
  );

  const selected = templates.find((t) => t.template_id === selectedId) ?? null;
  const isDirty =
    (isNew || selected !== null) && selected?.svg_content !== draft.svg_content;

  /** How many printable targets actually use this frame */
  const frameUsage = useMemo(() => {
    if (!draft.template_id) return 0;
    return targets.filter((t) => resolveCard(t.character, t.variant).frame_target === draft.template_id).length;
  }, [targets, draft.template_id]);

  const previewTarget = useMemo(
    () =>
      targets.find((t) => targetKey(t) === previewKey) ??
      targets[0] ??
      null,
    [targets, previewKey]
  );

  const variableValues = useMemo(
    () => mergeVariableValues(draft.variables, varOverrides),
    [draft.variables, varOverrides]
  );

  const compiledPreview = useMemo(
    () =>
      previewTarget
        ? SvgFactory.compile(
            draft.svg_content || SHOWCASE_SVG,
            previewTarget.character,
            previewTarget.variant,
            printRarity,
            variableValues
          )
        : null,
    [draft.svg_content, previewTarget, printRarity, variableValues]
  );

  const validation = useMemo(
    () => SvgFactory.validateXml(draft.svg_content),
    [draft.svg_content]
  );

  const usedTokens = useMemo(
    () => SvgFactory.usedTokens(draft.svg_content),
    [draft.svg_content]
  );

  function openTemplate(record: TemplateRecord) {
    setSelectedId(record.template_id);
    setIsNew(false);
    setDraft(toDraft(record));
  }

  function newTemplate() {
    setSelectedId(null);
    setIsNew(true);
    setDraft({
      template_id: `frame_custom_${Date.now().toString(36)}`,
      name: "Untitled Frame",
      description: "",
      target_rarity: "ALL",
      viewbox: "0 0 750 1050",
      variables: SHOWCASE_VARIABLES,
      svg_content: SHOWCASE_SVG,
    });
  }

  async function save() {
    if (saving) return;
    const problems: string[] = [];
    {
      const seenVars = new Set<string>();
      for (const v of draft.variables) {
        if (!VARIABLE_KEY_RE.test(v.key))
          problems.push(`variable key "${v.key}" must be uppercase letters/digits/_ (2-40 chars)`);
        else if (seenVars.has(v.key))
          problems.push(`duplicate variable key: ${v.key}`);
        seenVars.add(v.key);
      }
    }
    if (!draft.template_id.trim()) problems.push("template_id is required");
    else if (!/^[a-zA-Z0-9_-]+$/.test(draft.template_id.trim()))
      problems.push("template_id may only contain letters, digits, - and _");
    if (!draft.name.trim()) problems.push("name is required");
    if (!draft.svg_content.trim()) problems.push("SVG content is empty");
    if (!validation.ok) problems.push(`Invalid SVG: ${validation.error}`);

    if (problems.length > 0) {
      toast({
        title: "Cannot save template",
        description: problems.join(" • "),
        variant: "error",
      });
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast({
          title: "Save failed",
          description: data.error ?? "Unknown error",
          variant: "error",
        });
        return;
      }
      toast({
        title: isNew ? "Template created" : "Template updated",
        description: `${draft.name} (${draft.template_id})`,
        variant: "success",
      });
      await load();
      setSelectedId(draft.template_id);
      setIsNew(false);
    } catch (error) {
      toast({
        title: "Network error",
        description: String(error),
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  }

  async function deleteTemplate(record: TemplateRecord) {
    if (
      !window.confirm(
        `Delete template "${record.name}" (${record.template_id})?\nTargets referencing it as their frame will fall back to their character's default frame.`
      )
    )
      return;
    try {
      const response = await fetch(
        `/api/templates?template_id=${encodeURIComponent(record.template_id)}`,
        { method: "DELETE" }
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      toast({
        title: "Template deleted",
        description: record.name,
        variant: "success",
      });
      if (selectedId === record.template_id) {
        setSelectedId(null);
        setIsNew(false);
        setDraft(emptyDraft);
      }
      await load();
    } catch (error) {
      toast({ title: "Delete failed", description: String(error), variant: "error" });
    }
  }

  function updateVariable(index: number, patch: Partial<TemplateVariable>) {
    setDraft((d) => ({
      ...d,
      variables: d.variables.map((v, i) => (i === index ? { ...v, ...patch } : v)),
    }));
  }

  function addVariable() {
    const seq = draft.variables.length + 1;
    let key = `VAR_${seq}`;
    while (draft.variables.some((v) => v.key === key)) {
      key = `VAR_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    }
    setDraft((d) => ({
      ...d,
      variables: [...d.variables, { key, label: `Variable ${seq}`, type: "text", default: "" }],
    }));
  }

  function removeVariable(index: number) {
    setDraft((d) => ({ ...d, variables: d.variables.filter((_, i) => i !== index) }));
  }

  function applyThemePreset(preset: (typeof THEME_PRESETS)[number]) {
    let vars = [...draft.variables];
    for (const [key, color] of Object.entries(preset.colors)) {
      const i = vars.findIndex((v) => v.key === key);
      if (i >= 0) vars[i] = { ...vars[i], default: color };
      else {
        const src = THEME_VARIABLES.find((tv) => tv.key === key);
        if (src) vars.push({ ...src, default: color });
      }
    }
    if (Object.keys(preset.colors).length === 0) {
      // "Mono Dark" = restore canonical B&W defaults on THEME_* entries
      vars = vars.map((v) => {
        const src = THEME_VARIABLES.find((tv) => tv.key === v.key);
        return src ? { ...v, default: src.default } : v;
      });
    }
    setDraft({ ...draft, variables: vars });
    setVarOverrides({});
  }

  function insertToken(token: string) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const { selectionStart: start, selectionEnd: end, value } = textarea;
    const next =
      value.slice(0, start) + token + (start === end ? "" : value.slice(end));
    setDraft((d) => ({ ...d, svg_content: next }));
    requestAnimationFrame(() => {
      textarea.focus();
      const cursor = start + token.length;
      textarea.setSelectionRange(cursor, cursor);
    });
  }

  async function downloadSingle(format: "svg" | "png") {
    if (!compiledPreview || !previewTarget || downloading) return;
    const resolved = resolveCard(previewTarget.character, previewTarget.variant, printRarity);
    const base =
      previewTarget.variant.variant_key === "base"
        ? previewTarget.character.character_id
        : `${previewTarget.character.character_id}_${previewTarget.variant.variant_key}`;
    setDownloading(true);
    try {
      await downloadCompiledCard(compiledPreview, base, format,format === "png" ? 2 : 1);
      toast({
        title: `Downloaded ${format.toUpperCase()}`,
        description: `${previewTarget.character.name} · ${resolved.variant_name}`,
        variant: "success",
      });
    } catch (error) {
      toast({
        title: "Download failed",
        description: String(error),
        variant: "error",
      });
    } finally {
      setDownloading(false);
    }
  }

  if (loading) {
    return (
      <div className="grid h-96 place-items-center rounded-2xl border border-border bg-card">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-primary" />
          <p className="text-sm text-muted-foreground">Loading studio…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[240px_minmax(0,1fr)_minmax(0,1fr)]">
      {/* --- Template registry --- */}
      <aside className="flex max-h-[calc(100vh-200px)] flex-col overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Templates ({templates.length})
          </h2>
          <Button
            size="sm"
            variant="outline"
            onPress={newTemplate}
            className="px-2 py-1 text-xs"
          >
            + New
          </Button>
        </div>
        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {templates.map((template) => (
            <button
              key={template.template_id}
              onClick={() => openTemplate(template)}
              className={`group w-full rounded-lg border px-2.5 py-2 text-left transition ${
                selectedId === template.template_id && !isNew
                  ? "border-ring bg-ring/10"
                  : "border-transparent hover:bg-muted"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold">{template.name}</span>
                <span
                  role="button"
                  title="Delete template"
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteTemplate(template);
                  }}
                  className="hidden shrink-0 rounded p-1 text-muted-foreground hover:text-destructive group-hover:block"
                >
                  <svg
                    className="h-3 w-3"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
                    <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  </svg>
                </span>
              </div>
              <span className="font-mono text-[10px] text-muted-foreground">
                {template.template_id}
              </span>
            </button>
          ))}
          {templates.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">
              No templates yet — create one.
            </p>
          )}
        </div>
      </aside>

      {/* --- Editor --- */}
      <section className="flex max-h-[calc(100vh-200px)] flex-col overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold">SVG Editor</h2>
            {isNew ? (
              <span className="rounded-md bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
                NEW
              </span>
            ) : isDirty ? (
              <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                UNSAVED
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                validation.ok
                  ? "bg-success/15 text-success"
                  : "bg-destructive/15 text-destructive"
              }`}
            >
              {validation.ok ? "VALID XML" : "INVALID XML"}
            </span>
            <Button
              size="sm"
              variant="primary"
              onPress={() => void save()}
              isDisabled={saving || (!isNew && !isDirty)}
            >
              {saving ? "Saving…" : "Save template"}
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-3 overflow-y-auto px-4 py-3">
          <div className="grid grid-cols-2 gap-2.5">
            <Labeled label="Name">
              <Input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Unibody Glass Card v1"
                className="h-8 w-full text-xs"
              />
            </Labeled>
            <Labeled label="Template ID" hint={isNew ? undefined : "immutable"}>
              <Input
                value={draft.template_id}
                onChange={(e) =>
                  setDraft({ ...draft, template_id: e.target.value })
                }
                disabled={!isNew}
                placeholder="frame_unibody_v1"
                className="h-8 w-full font-mono text-xs disabled:opacity-60"
              />
            </Labeled>
            <Labeled label="Target rarity">
              <HeroSelect
                ariaLabel="Target rarity"
                value={draft.target_rarity}
                onChange={(v) => setDraft({ ...draft, target_rarity: v })}
                options={[
                  { id: "ALL", label: "ALL" },
                  ...RARITIES.map((rarity) => ({ id: rarity, label: rarity })),
                ]}
              />
            </Labeled>
            <Labeled label="ViewBox">
              <Input
                value={draft.viewbox}
                onChange={(e) => setDraft({ ...draft, viewbox: e.target.value })}
                placeholder="0 0 750 1050"
                className="h-8 w-full font-mono text-xs"
              />
            </Labeled>
          </div>

          <Labeled label="Description">
            <Input
              value={draft.description}
              onChange={(e) =>
                setDraft({ ...draft, description: e.target.value })
              }
              placeholder="Design notes for other designers…"
              className="h-8 w-full text-xs"
            />
          </Labeled>

          {/* Variables & theme — the template's own token schema */}
          <div className="rounded-lg border border-border bg-muted/20 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Variables &amp; theme
                </span>
                {THEME_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => applyThemePreset(preset)}
                    className="rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold text-muted-foreground transition hover:border-ring hover:text-foreground"
                    title={
                      Object.keys(preset.colors).length === 0
                        ? "Reset THEME_* colors to the canonical B&W palette"
                        : `Apply ${preset.id} palette to THEME_* colors`
                    }
                  >
                    {preset.id}
                  </button>
                ))}
              </div>
              <Button size="sm" variant="outline" onPress={addVariable}>
                + Add variable
              </Button>
            </div>
            {draft.variables.length === 0 && (
              <p className="text-[11px] text-muted-foreground">
                No custom variables — add one, then use <span className="font-mono">[[[$KEY]]]</span> anywhere in the SVG.
              </p>
            )}
            <div className="space-y-1.5">
              {draft.variables.map((v, i) => {
                const validKey = VARIABLE_KEY_RE.test(v.key);
                return (
                  <div key={i} className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() => insertToken(`[[${`$${v.key}`}]]`)}
                      title={`Insert [[$${v.key}]] at cursor`}
                      className="w-20 shrink-0 cursor-pointer text-left font-mono text-[10px] text-muted-foreground transition hover:text-foreground"
                    >
                      {`[[${`$${v.key}`}]]`}
                    </button>
                    <input
                      value={v.key}
                      onChange={(e) => updateVariable(i, { key: e.target.value.toUpperCase() })}
                      spellCheck={false}
                      aria-label="Variable key"
                      className={`h-7 w-28 rounded border bg-input px-1.5 font-mono text-[11px] outline-none transition focus:border-ring ${
                        validKey ? "border-border" : "border-destructive"
                      }`}
                    />
                    <select
                      value={v.type}
                      onChange={(e) =>
                        updateVariable(i, { type: e.target.value as TemplateVariable["type"] })
                      }
                      aria-label="Variable type"
                      className="h-7 cursor-pointer rounded border border-border bg-input px-1 text-[11px] outline-none"
                    >
                      <option value="text">text</option>
                      <option value="color">color</option>
                    </select>
                    {v.type === "color" ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="color"
                          value={/^#[0-9a-fA-F]{6}$/.test(v.default) ? v.default : "#000000"}
                          onChange={(e) => updateVariable(i, { default: e.target.value })}
                          aria-label={`${v.label} color`}
                          className="h-7 w-8 cursor-pointer rounded border border-border bg-input p-0.5"
                        />
                        <Input
                          value={v.default}
                          onChange={(e) => updateVariable(i, { default: e.target.value })}
                          placeholder="#0d0f15"
                          aria-label={`${v.label} hex`}
                          className="h-7 w-24 rounded border px-1.5 font-mono text-[11px]"
                          disabled={false}
                        />
                      </div>
                    ) : (
                      <Input
                        value={v.default}
                        onChange={(e) => updateVariable(i, { default: e.target.value })}
                        placeholder={`${v.label}…`}
                        aria-label={`${v.label} default`}
                        className="h-7 w-40 rounded border px-1.5 text-[11px]"
                      />
                    )}
                    <Input
                      value={varOverrides[v.key] ?? ""}
                      onChange={(e) =>
                        setVarOverrides((o) => {
                          if (e.target.value) return { ...o, [v.key]: e.target.value };
                          const rest = { ...o };
                          delete rest[v.key];
                          return rest;
                        })
                      }
                      placeholder="override (preview)"
                      aria-label={`${v.key} preview override`}
                      className="h-7 w-28 rounded border px-1.5 text-[11px]"
                    />
                    <button
                      onClick={() => removeVariable(i)}
                      aria-label={`Remove ${v.key}`}
                      className="h-7 w-7 rounded border border-border text-xs text-muted-foreground transition hover:border-destructive hover:text-destructive"
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex flex-wrap items-center gap-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Card tokens
              </span>
              {TOKENS.map((token) => (
                <button
                  key={token}
                  onClick={() => insertToken(token)}
                  title={`Insert ${token}`}
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition ${
                    usedTokens.includes(token)
                      ? "border-ring bg-ring/10 text-foreground"
                      : "border-border text-muted-foreground hover:border-ring hover:text-foreground"
                  }`}
                >
                  {token}
                </button>
              ))}
            </div>
            <textarea
              ref={textareaRef}
              value={draft.svg_content}
              onChange={(e) =>
                setDraft({ ...draft, svg_content: e.target.value })
              }
              spellCheck={false}
              rows={18}
              className="svg-code-editor h-full min-h-72 w-full resize-y rounded-lg border border-border bg-input p-3 font-mono text-xs outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30"
            />
            <p className="mt-1 flex items-center gap-3 text-[11px] text-muted-foreground">
              <span className="font-mono">
                {draft.svg_content.length.toLocaleString()} chars
              </span>
              <span>{usedTokens.length}/{TOKENS.length} tokens used</span>
              {draft.template_id && (
                <span>
                  {frameUsage} card target{frameUsage === 1 ? "" : "s"} use this frame
                </span>
              )}
            </p>
          </div>

          {!validation.ok && (
            <pre className="whitespace-pre-wrap rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 font-mono text-[11px] text-destructive">
              {validation.error}
            </pre>
          )}
        </div>
      </section>

      {/* --- Preview & Export --- */}
      <section className="flex max-h-[calc(100vh-200px)] flex-col overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h2 className="text-sm font-bold">Live Preview</h2>
          <div className="flex items-center gap-2">
            <HeroSelect
              ariaLabel="Preview target"
              value={previewTarget ? targetKey(previewTarget) : ""}
              onChange={(v) => setPreviewKey(v)}
              options={targets.map((t) => {
                const resolved = resolveCard(t.character, t.variant);
                return {
                  id: targetKey(t),
                  label: `${t.character.name}${t.variant.variant_key !== "base" ? ` · ${resolved.variant_name}` : " · Base"}`,
                };
              })}
              className="max-w-52"
            />
            <HeroSelect
              ariaLabel="Print rarity"
              value={printRarity}
              onChange={(v) => setPrintRarity(v as Rarity)}
              options={RARITIES.map((rarity) => ({ id: rarity, label: rarity }))}
              className="max-w-36"
            />
            <HeroSelect
              ariaLabel="Zoom level"
              value={String(zoom)}
              onChange={(v) => setZoom(Number(v))}
              options={[0.35, 0.5, 0.65, 0.8, 1].map((z) => ({
                id: String(z),
                label: `${Math.round(z * 100)}%`,
              }))}
            />
          </div>
        </div>

        <div className="preview-surface hide-scrollbars flex-1 overflow-auto p-4">
          {compiledPreview ? (
            <div
              className="mx-auto"
              style={{
                width: 750 * zoom,
                height: readSvgHeight(draft.svg_content) * zoom,
              }}
            >
              <iframe
                title="Compiled card preview"
                sandbox=""
                srcDoc={previewDocument(compiledPreview)}
                style={{
                  width: 750,
                  height: readSvgHeight(draft.svg_content),
                  transform: `scale(${zoom})`,
                  transformOrigin: "top left",
                  border: "none",
                }}
                className="rounded-xl shadow-2xl"
              />
            </div>
          ) : (
            <div className="grid h-full place-items-center text-sm text-muted-foreground">
              Add a character with a variant to see the preview
            </div>
          )}
        </div>

        {previewTarget && compiledPreview && (
          <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
            <span className="truncate text-xs text-muted-foreground">
              <span className="font-mono">
                {resolveCard(previewTarget.character, previewTarget.variant, printRarity).card_code}
              </span>
              {" · "}
              <span
                className="font-bold"
                style={{ color: RARITY_COLORS[printRarity] }}
              >
                {printRarity}
              </span>
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                onPress={() => void downloadSingle("svg")}
                isDisabled={downloading}
              >
                SVG
              </Button>
              <Button
                size="sm"
                variant="outline"
                onPress={() => void downloadSingle("png")}
                isDisabled={downloading}
              >
                PNG 2×
              </Button>
              <Button
                size="sm"
                variant="primary"
                onPress={() => setExportOpen(true)}
                isDisabled={targets.length === 0}
              >
                Batch Export…
              </Button>
            </div>
          </div>
        )}
      </section>

      {exportOpen && templates.length > 0 && (
        <ExportDialog
          templates={templates}
          targets={targets}
          onClose={() => setExportOpen(false)}
        />
      )}
    </div>
  );
}

/* ---------- helpers ---------- */

function toDraft(record: TemplateRecord): Draft {
  return {
    template_id: record.template_id,
    name: record.name,
    description: record.description ?? "",
    target_rarity: record.target_rarity ?? "ALL",
    viewbox: record.viewbox,
    variables: record.variables ?? [],
    svg_content: record.svg_content,
  };
}

function Labeled({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
        {label}
        {hint && ` · ${hint}`}
      </span>
      {children}
    </label>
  );
}
