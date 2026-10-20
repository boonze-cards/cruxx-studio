"use client";

import { useEffect, useRef, useState } from "react";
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
  useOverlayState,
} from "@heroui/react";
import { type CharacterRecord } from "@/lib/svgFactory";
import { useToast } from "@/components/toast";

interface Props {
  initial: CharacterRecord | null; // null => create mode
  onClose: () => void;
  onSaved: (record: CharacterRecord) => void;
}

interface Draft {
  character_id: string;
  name: string;
  category: string;
  tagsText: string;
  image_url: string;
  fg_image: string;
  bg_image: string;
  frame_variant: string;
  attack: string;
  defense: string;
  health: string;
  wishlist_count: string;
}

function toDraft(record: CharacterRecord | null): Draft {
  return {
    character_id: record?.character_id ?? "",
    name: record?.name ?? "",
    category: record?.category ?? "",
    tagsText: record?.tags ? parseTagsSafe(record.tags) : "",
    image_url: record?.image_url ?? "",
    fg_image: record?.fg_image ?? "",
    bg_image: record?.bg_image ?? "",
    frame_variant: record?.frame_variant ?? "",
    attack: String(record?.attack ?? 0),
    defense: String(record?.defense ?? 0),
    health: String(record?.health ?? 0),
    wishlist_count: String(record?.wishlist_count ?? 0),
  };
}

function parseTagsSafe(tags: string): string {
  try {
    const parsed = JSON.parse(tags);
    return Array.isArray(parsed) ? parsed.join(", ") : tags;
  } catch {
    return tags;
  }
}

/** FG/BG image slot: URL input + upload-to-db button (POST /api/media). */
function ImageSlotField({
  label,
  hint,
  value,
  onValue,
}: {
  label: string;
  hint: string;
  value: string;
  onValue: (v: string) => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/media", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error ?? `HTTP ${res.status}`);
      onValue(data.url);
      toast({ title: "Image stored", description: data.url, variant: "success" });
    } catch (error) {
      toast({ title: "Upload failed", description: String(error), variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  const inputClass = "w-full rounded-lg text-sm";

  return (
    <Field label={label} hint={hint}>
      <div className="flex gap-2">
        <Input
          className={inputClass}
          value={value}
          onChange={(e) => onValue(e.target.value)}
          placeholder="/api/media/… or https://…"
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
            e.target.value = "";
          }}
        />
        <Button
          size="sm"
          variant="outline"
          isDisabled={busy}
          onPress={() => fileRef.current?.click()}
        >
          {busy ? "…" : "Upload"}
        </Button>
      </div>
    </Field>
  );
}

export function CharacterModal({ initial, onClose, onSaved }: Props) {
  const { toast } = useToast();
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [saving, setSaving] = useState(false);
  const [registry, setRegistry] = useState<string[]>([]);

  // Controlled HeroUI modal — closes on Escape / backdrop press natively.
  const modalState = useOverlayState({
    isOpen: true,
    onOpenChange: (open) => {
      if (!open) onClose();
    },
  });

  useEffect(() => {
    // fetch on mount
    void fetch("/api/categories")
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: Array<{ name: string }>) =>
        setRegistry(rows.map((row) => row.name).sort())
      )
      .catch(() => undefined);
  }, []);

  const problems: string[] = [];
  if (!draft.character_id.trim()) problems.push("character_id is required");
  else if (!/^[a-zA-Z0-9_-]+$/.test(draft.character_id.trim()))
    problems.push("character_id may only contain letters, digits, - and _");
  if (!draft.name.trim()) problems.push("name is required");
  for (const stat of ["attack", "defense", "health", "wishlist_count"] as const) {
    const raw = draft[stat];
    if (raw !== "" && (Number.isNaN(Number(raw)) || Number(raw) < 0))
      problems.push(`${stat} must be a non-negative number`);
  }

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (problems.length > 0 || saving) return;
    setSaving(true);

    const tags = draft.tagsText
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const body = {
      character_id: draft.character_id.trim(),
      name: draft.name.trim(),
      category: draft.category.trim() || "General",
      tags,
      attack: Number(draft.attack) || 0,
      defense: Number(draft.defense) || 0,
      health: Number(draft.health) || 0,
      image_url: draft.image_url.trim(),
      fg_image: draft.fg_image.trim() || null,
      bg_image: draft.bg_image.trim() || null,
      frame_variant: draft.frame_variant.trim(),
      wishlist_count: Number(draft.wishlist_count) || 0,
      initialize_base_variant: !initial, // create the protected base variant on new
    };

    try {
      const response = await fetch("/api/characters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast({
          title: "Save failed",
          description: data.error ?? "Unknown error",
          variant: "error",
        });
        setSaving(false);
        return;
      }
      toast({
        title: initial ? "Character updated" : "Character created",
        description: body.name,
        variant: "success",
      });
      onSaved({
        ...body,
        tags: JSON.stringify(tags),
        variants: initial?.variants ?? [],
      } as CharacterRecord);
    } catch (error) {
      toast({ title: "Network error", description: String(error), variant: "error" });
      setSaving(false);
    }
  }

  const inputClass = "w-full rounded-lg text-sm";

  return (
    <Modal state={modalState}>
      <ModalBackdrop>
        <ModalContainer placement="center" size="lg">
          <ModalDialog>
            <ModalHeader>
              <ModalHeading className="text-base font-bold">
                {initial ? "Edit Character" : "New Character"}
              </ModalHeading>
              <ModalCloseTrigger aria-label="Close">✕</ModalCloseTrigger>
            </ModalHeader>

            <ModalBody>
              <form onSubmit={handleSave} noValidate>
                <datalist id="category-registry-list">
                  {registry.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Character ID" hint="Unique — letters, digits, -, _">
                    <Input
                      className={inputClass}
                      value={draft.character_id}
                      onChange={(e) => update("character_id", e.target.value)}
                      placeholder="char_dua_lipa"
                      disabled={Boolean(initial)}
                      required
                    />
                  </Field>
                  <Field label="Name">
                    <Input
                      className={inputClass}
                      value={draft.name}
                      onChange={(e) => update("name", e.target.value)}
                      placeholder="Dua Lipa"
                      required
                    />
                  </Field>
                  <Field label="Category" hint="Registry names autocomplete · new ones auto-register">
                    <Input
                      className={inputClass}
                      value={draft.category}
                      onChange={(e) => update("category", e.target.value)}
                      placeholder="Music"
                      list="category-registry-list"
                    />
                  </Field>
                  <Field label="Tags" hint="Comma-separated · catalog metadata">
                    <Input
                      className={inputClass}
                      value={draft.tagsText}
                      onChange={(e) => update("tagsText", e.target.value)}
                      placeholder="GOAT, Football, World-Cup"
                    />
                  </Field>
                  <Field
                    label="Default Artwork URL"
                    hint="base artwork — [[$IMAGE_URL]] fallback"
                  >
                    <Input
                      className={inputClass}
                      value={draft.image_url}
                      onChange={(e) => update("image_url", e.target.value)}
                      placeholder="https://…"
                    />
                  </Field>
                  <ImageSlotField
                    label="FG — subject cutout"
                    hint="Transparent PNG bottom-anchored on the plaque"
                    value={draft.fg_image}
                    onValue={(v) => update("fg_image", v)}
                  />
                  <ImageSlotField
                    label="BG — close-up portrait"
                    hint="Face/scene duotoned into the paint · empty = paint-only"
                    value={draft.bg_image}
                    onValue={(v) => update("bg_image", v)}
                  />
                  <Field label="Default Frame" hint="template_id — variants may override">
                    <Input
                      className={`${inputClass} font-mono text-xs`}
                      value={draft.frame_variant}
                      onChange={(e) => update("frame_variant", e.target.value)}
                      placeholder="(empty → primary showcase frame)"
                    />
                  </Field>
                  <Field label="Wishlist Count" hint="Bot-side popularity metric">
                    <Input
                      type="number"
                      min={0}
                      className={inputClass}
                      value={draft.wishlist_count}
                      onChange={(e) => update("wishlist_count", e.target.value)}
                    />
                  </Field>
                </div>

                {/* Volatile gameplay stats — kept for crux card-mint snapshots,
                    deliberately never printed on the card. */}
                <details className="mt-5 rounded-xl border border-border bg-muted/30">
                  <summary className="cursor-pointer px-4 py-2.5 text-xs font-semibold text-muted-foreground">
                    Gameplay stats (volatile · not printed on card)
                  </summary>
                  <div className="grid grid-cols-3 gap-3 px-4 pb-4 pt-1">
                    <Stat label="Attack" value={draft.attack} onChange={(v) => update("attack", v)} />
                    <Stat label="Defense" value={draft.defense} onChange={(v) => update("defense", v)} />
                    <Stat label="Health" value={draft.health} onChange={(v) => update("health", v)} />
                  </div>
                </details>

                {problems.length > 0 && (
                  <ul className="mt-4 space-y-1 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    {problems.map((problem) => (
                      <li key={problem}>• {problem}</li>
                    ))}
                  </ul>
                )}

                <div className="mt-6 flex items-center justify-end gap-2">
                  <Button variant="ghost" onPress={onClose}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    isDisabled={problems.length > 0 || saving}
                  >
                    {saving ? "Saving…" : initial ? "Save changes" : "Create character"}
                  </Button>
                </div>
              </form>
            </ModalBody>
          </ModalDialog>
        </ModalContainer>
      </ModalBackdrop>
    </Modal>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
    </label>
  );
}

function Stat({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <Input
        type="number"
        min={0}
        step={1}
        className="w-full rounded-lg"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}
