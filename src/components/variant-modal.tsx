"use client";

import { useState } from "react";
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
import { type VariantRecord } from "@/lib/svgFactory";
import { useToast } from "@/components/toast";

interface Props {
  character: { character_id: string; name: string };
  initial: VariantRecord | null; // null => create mode
  onClose: () => void;
  onSaved: (record: VariantRecord) => void;
}

interface Draft {
  variant_key: string;
  variant_name: string;
  image_url: string;
  frame_variant: string;
  card_code: string;
  edition: string;
}

export function VariantModal({ character, initial, onClose, onSaved }: Props) {
  const { toast } = useToast();
  const isBase = initial?.variant_key === "base";
  const [draft, setDraft] = useState<Draft>(() => ({
    variant_key: initial?.variant_key ?? "",
    variant_name: initial?.variant_name ?? "",
    image_url: initial?.image_url ?? "",
    frame_variant: initial?.frame_variant ?? "",
    card_code: initial?.card_code ?? "",
    edition: initial?.edition == null ? "" : String(initial.edition),
  }));
  const [saving, setSaving] = useState(false);

  // Controlled HeroUI modal — Escape / backdrop close handled by react-aria.
  const modalState = useOverlayState({
    isOpen: true,
    onOpenChange: (open) => {
      if (!open) onClose();
    },
  });

  const problems: string[] = [];
  if (!initial) {
    if (!draft.variant_key.trim()) problems.push("variant_key is required");
    else if (/[^a-z0-9-]/.test(draft.variant_key.trim()))
      problems.push("variant_key: lowercase letters, digits and - only");
  }
  if (!draft.variant_name.trim()) problems.push("variant name is required");
  if (draft.edition !== "" && (Number.isNaN(Number(draft.edition)) || Number(draft.edition) < 0))
    problems.push("edition must be a non-negative number");

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (problems.length > 0 || saving) return;
    setSaving(true);

    const body = {
      character_id: character.character_id,
      variant_key: draft.variant_key.trim(),
      variant_name: draft.variant_name.trim(),
      image_url: draft.image_url.trim(),
      frame_variant: draft.frame_variant.trim(),
      card_code: draft.card_code.trim() || null, // empty → auto-derive next
      edition: draft.edition === "" ? null : Number(draft.edition),
    };

    try {
      const response = await fetch("/api/variants", {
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
        title: initial ? "Variant updated" : "Variant created",
        description: `${character.name} · ${body.variant_name}`,
        variant: "success",
      });
      onSaved({
        character_id: character.character_id,
        variant_key: data.variant_key ?? body.variant_key,
        variant_name: body.variant_name,
        image_url: body.image_url || null,
        frame_variant: body.frame_variant || null,
        card_code: data.card_code ?? body.card_code,
        edition: body.edition,
      });
    } catch (error) {
      toast({ title: "Network error", description: String(error), variant: "error" });
      setSaving(false);
    }
  }

  const inputClass = "w-full rounded-lg";

  return (
    <Modal state={modalState}>
      <ModalBackdrop>
        <ModalContainer placement="center" size="lg">
          <ModalDialog>
            <ModalHeader>
              <div className="min-w-0 flex-1 leading-tight">
                <ModalHeading className="text-base font-bold">
                  {initial ? "Edit Variant" : "New Variant"}
                </ModalHeading>
                <p className="text-xs text-muted-foreground">
                  {character.name}
                  {isBase && " · base variant is protected and always exists"}
                </p>
              </div>
              <ModalCloseTrigger aria-label="Close">✕</ModalCloseTrigger>
            </ModalHeader>

            <ModalBody>
              <form onSubmit={handleSave} noValidate>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium">Variant key</span>
                    <Input
                      className={`${inputClass} font-mono text-xs`}
                      value={draft.variant_key}
                      onChange={(e) =>
                        update(
                          "variant_key",
                          e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-")
                        )
                      }
                      placeholder="2023-championship"
                      disabled={Boolean(initial)} // immutable after creation
                      required
                    />
                    <span className="text-[11px] text-muted-foreground">
                      Slug used for filenames &amp; API. Immutable after creation.
                    </span>
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium">Variant name</span>
                    <Input
                      className={inputClass}
                      value={draft.variant_name}
                      onChange={(e) => update("variant_name", e.target.value)}
                      placeholder="2023 Championship"
                      required
                    />
                    <span className="text-[11px] text-muted-foreground">
                      Shown on the card&apos;s variant tab (uppercased).
                    </span>
                  </label>
                </div>

                <label className="mt-4 flex flex-col gap-1.5">
                  <span className="text-sm font-medium">Artwork URL</span>
                  <Input
                    className={inputClass}
                    value={draft.image_url}
                    onChange={(e) => update("image_url", e.target.value)}
                    placeholder="https://… (blank = inherit character's default artwork)"
                  />
                </label>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium">Card code</span>
                    <Input
                      className={`${inputClass} font-mono text-xs`}
                      value={draft.card_code}
                      onChange={(e) => update("card_code", e.target.value)}
                      placeholder="GG-002 (blank = auto)"
                    />
                    <span className="text-[11px] text-muted-foreground">
                      Printed in the notch as #CODE. Blank derives the next number.
                    </span>
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium">Edition</span>
                    <Input
                      type="number"
                      min={0}
                      className={inputClass}
                      value={draft.edition}
                      onChange={(e) => update("edition", e.target.value)}
                      placeholder="42 → prints as #042"
                    />
                  </label>

                </div>

                <label className="mt-4 flex flex-col gap-1.5">
                  <span className="text-sm font-medium">Frame override</span>
                  <Input
                    className={`${inputClass} font-mono text-xs`}
                    value={draft.frame_variant}
                    onChange={(e) => update("frame_variant", e.target.value)}
                    placeholder="frame_unibody_v1 (blank = inherit)"
                  />
                  <span className="text-[11px] text-muted-foreground">
                    template_id of an SVG template — blank uses the character&apos;s default
                    frame.
                  </span>
                </label>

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
                    {saving ? "Saving…" : initial ? "Save changes" : "Create variant"}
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
