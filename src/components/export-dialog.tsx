"use client";

import { useMemo, useState } from "react";
import {
  Button,
  Modal,
  ModalBackdrop,
  ModalBody,
  ModalCloseTrigger,
  ModalContainer,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  ModalHeading,
  ToggleButton,
  useOverlayState,
} from "@heroui/react";
import {
  DEFAULT_PRINT_RARITY,
  RARITIES,
  type CardTarget,
  type Rarity,
  type TemplateRecord,
  resolveCard,
} from "@/lib/svgFactory";
import { rarityBadgeStyle } from "@/lib/rarity";
import { downloadBlob, exportBatchCards } from "@/lib/exportCards";
import { HeroSelect } from "@/components/hero-select";
import { useToast } from "@/components/toast";

interface Props {
  templates: TemplateRecord[];
  targets: CardTarget[];
  onClose: () => void;
}

type ExportFormat = "svg" | "png";

const targetKey = (t: CardTarget) => `${t.character.character_id}:${t.variant.variant_key}`;

export function ExportDialog({
  templates,
  targets,
  onClose,
}: Props) {
  const { toast } = useToast();
  const [frameOverride, setFrameOverride] = useState<string>(""); // "" = each card's own frame
  const [printRarity, setPrintRarity] = useState<Rarity>(DEFAULT_PRINT_RARITY);
  const [format, setFormat] = useState<ExportFormat>("svg");
  const [scale, setScale] = useState<(1 | 2 | 3 | 4)>(2);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(targets.map(targetKey))
  );
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);

  const modalState = useOverlayState({
    isOpen: true,
    onOpenChange: (open) => {
      if (!open && !running) onClose();
    },
  });

  const selectedTargets = useMemo(
    () => targets.filter((t) => selected.has(targetKey(t))),
    [targets, selected]
  );

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function run() {
    if (selectedTargets.length === 0 || running) return;
    setRunning(true);
    setProgress({ current: 0, total: selectedTargets.length, label: "" });

    try {
      const blob = await exportBatchCards(
        selectedTargets,
        new Map(templates.map((t) => [t.template_id, t] as const)),
        {
          format,
          scale,
          inlineImages: format === "png",
          templateOverride: frameOverride || undefined,
          printRarity,
          onProgress: (current, total, label) =>
            setProgress({ current, total, label }),
        }
      );
      if (!blob) {
        toast({ title: "Nothing to export", variant: "error" });
        setRunning(false);
        return;
      }
      downloadBlob(
        blob,
        `cards_${format}_${scale}x_${selectedTargets.length}_${Date.now()}.zip`
      );
      toast({
        title: `Exported ${selectedTargets.length} card(s)`,
        description: `${format.toUpperCase()} at ${scale}× · packaged as ZIP`,
        variant: "success",
      });
      onClose();
    } catch (error) {
      toast({
        title: "Export failed",
        description: String(error),
        variant: "error",
      });
      setRunning(false);
    }
  }

  return (
    <Modal state={modalState}>
      <ModalBackdrop isDismissable={!running}>
        <ModalContainer placement="center" size="lg">
          <ModalDialog>
            <ModalHeader>
              <ModalHeading className="text-base font-bold">Batch Export</ModalHeading>
              <ModalCloseTrigger aria-label="Close" isDisabled={running}>
                ✕
              </ModalCloseTrigger>
            </ModalHeader>

            <ModalBody>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5 text-sm">
                  <span className="font-medium">Frame</span>
                  <HeroSelect
                    ariaLabel="Frame override"
                    value={frameOverride}
                    onChange={(v) => setFrameOverride(v)}
                    options={[
                      { id: "", label: "Each card's own frame" },
                      ...templates.map((t) => ({ id: t.template_id, label: t.name })),
                    ]}
                    className={running ? "pointer-events-none opacity-60" : ""}
                  />
                </label>

                <div className="flex flex-col gap-1.5 text-sm">
                  <span className="font-medium">Format</span>
                  <div className="flex gap-2">
                    {(["svg", "png"] as const).map((fmt) => (
                      <ToggleButton
                        key={fmt}
                        isSelected={format === fmt}
                        onChange={() => setFormat(fmt)}
                        isDisabled={running}
                        className="flex-1 rounded-lg border py-2 font-semibold uppercase"
                        style={
                          format === fmt
                            ? {
                                backgroundColor: "var(--primary)",
                                color: "var(--primary-foreground)",
                                borderColor: "var(--primary)",
                              }
                            : undefined
                        }
                      >
                        {fmt}
                      </ToggleButton>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium">Print tier</span>
                <HeroSelect
                  ariaLabel="Print rarity"
                  value={printRarity}
                  onChange={(v) => setPrintRarity(v as Rarity)}
                  options={RARITIES.map((rarity) => ({ id: rarity, label: rarity }))}
                  className={running ? "pointer-events-none opacity-60" : ""}
                />
                <span className="text-[11px] text-muted-foreground">
                  Every card prints with this tier label — rarity is a print
                  option, records stay tier-free.
                </span>
              </div>

              {format === "png" && (
                <div className="mt-3 flex flex-col gap-1.5 text-sm">
                  <span className="font-medium">PNG Scale</span>
                  <div className="flex gap-2">
                    {([1, 2, 3, 4] as const).map((s) => (
                      <ToggleButton
                        key={s}
                        isSelected={scale === s}
                        onChange={() => setScale(s)}
                        isDisabled={running}
                        className="flex-1 rounded-lg border py-2 text-sm font-semibold"
                        style={
                          scale === s
                            ? {
                                backgroundColor: "var(--accent)",
                                color: "var(--accent-foreground)",
                                borderColor: "var(--accent)",
                              }
                            : undefined
                        }
                      >
                        {s}×
                        <span className="ms-1 text-[10px] font-normal opacity-60">
                          {750 * s}px
                        </span>
                      </ToggleButton>
                    ))}
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    Rasterization runs client-side via canvas; variant artwork is
                    inlined best-effort (may be skipped if the host blocks CORS).
                  </span>
                </div>
              )}

              <div className="mt-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-medium">
                    Cards ({selected.size}/{targets.length})
                  </span>
                  <div className="flex gap-2 text-xs">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-primary"
                      onPress={() => setSelected(new Set(targets.map(targetKey)))}
                      isDisabled={running}
                    >
                      Select all
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-muted-foreground"
                      onPress={() => setSelected(new Set())}
                      isDisabled={running}
                    >
                      Clear
                    </Button>
                  </div>
                </div>
                <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-border p-2">
                  {targets.map((target) => {
                    const resolved = resolveCard(target.character, target.variant, printRarity);
                    const key = targetKey(target);
                    return (
                      <label
                        key={key}
                        className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition hover:bg-muted"
                      >
                        <input
                          type="checkbox"
                          checked={selected.has(key)}
                          onChange={() => toggle(key)}
                          disabled={running}
                          className="h-4 w-4 accent-[var(--primary)]"
                        />
                        <span className="w-36 shrink-0 truncate font-medium">
                          {target.character.name}
                        </span>
                        <span
                          key={resolved.variant_name}
                          className={`truncate rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                            target.variant.variant_key === "base"
                              ? "text-muted-foreground"
                              : "bg-primary/15 text-primary"
                          }`}
                        >
                          {resolved.variant_name}
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {resolved.card_code}
                        </span>
                        <span
                          style={rarityBadgeStyle(printRarity)}
                          className="ms-auto rounded-md border px-1.5 py-0.5 text-[9px] font-bold"
                        >
                          {resolved.rarity_code}
                        </span>
                        <span className="w-24 truncate font-mono text-[9px] text-muted-foreground">
                          {resolved.frame_target || "—"}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {progress && (
                <div className="mt-4">
                  <div className="mb-1.5 flex justify-between text-xs text-muted-foreground">
                    <span>{progress.label}</span>
                    <span className="font-mono">
                      {progress.current}/{progress.total}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{
                        width: `${(progress.current / Math.max(1, progress.total)) * 100}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </ModalBody>

            <ModalFooter>
              <Button variant="ghost" onPress={onClose} isDisabled={running}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onPress={() => void run()}
                isDisabled={running || selected.size === 0}
              >
                {running
                  ? "Exporting…"
                  : `Export ${selected.size} card${selected.size === 1 ? "" : "s"}`}
              </Button>
            </ModalFooter>
          </ModalDialog>
        </ModalContainer>
      </ModalBackdrop>
    </Modal>
  );
}
