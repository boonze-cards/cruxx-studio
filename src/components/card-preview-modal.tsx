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
  SvgFactory,
  mergeVariableValues,
  pickTemplateFor,
  resolveCard,
  type CardTarget,
  type Rarity,
  type TemplateRecord,
} from "@/lib/svgFactory";
import { previewDocument, readSvgHeight } from "@/lib/preview";
import { downloadCompiledCard } from "@/lib/exportCards";
import { RARITY_COLORS } from "@/lib/rarity";
import { useToast } from "@/components/toast";

/**
 * Enlarged, self-contained card preview — used by the data-studio rows.
 * Rarity is a print option here: pick a tier and the preview recompiles with
 * that tier's label (and prefers a frame designed for it). Offers instant
 * SVG/PNG download of the exact preview print.
 */
export function CardPreviewModal({
  target,
  templates,
  onClose,
}: {
  target: CardTarget | null;
  /** Available frame templates (id → svg + metadata for rarity-aware picking) */
  templates: TemplateRecord[];
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [downloading, setDownloading] = useState(false);
  const [printRarity, setPrintRarity] = useState<Rarity>(DEFAULT_PRINT_RARITY);

  // Mounted only while a target is open (parent gates rendering) — matches
  // the app-wide modal pattern; a forever-mounted controlled Modal leaves an
  // empty portal shell behind when closed (HeroUI/react-aria quirk).
  const modalState = useOverlayState({
    isOpen: true,
    onOpenChange: (open) => {
      if (!open) onClose();
    },
  });

  const resolved = target ? resolveCard(target.character, target.variant, printRarity) : null;

  const frameSvg = useMemo(() => {
    if (!resolved) return "";
    const frame = pickTemplateFor(templates, resolved.frame_target, printRarity);
    return frame?.svg_content ?? "";
  }, [resolved, templates, printRarity]);

  const compiled = useMemo(() => {
    if (!target || !resolved || !frameSvg) return "";
    return SvgFactory.compile(
      frameSvg,
      target.character,
      target.variant,
      printRarity,
      mergeVariableValues(pickTemplateFor(templates, resolved.frame_target, printRarity)?.variables)
    );
  }, [target, resolved, templates, printRarity, frameSvg]);

  const height = compiled ? readSvgHeight(frameSvg) : 1050;

  if (!target || !resolved) return null;

  async function download(format: "svg" | "png") {
    if (!target || !resolved || downloading) return;
    const base =
      target.variant.variant_key === "base"
        ? target.character.character_id
        : `${target.character.character_id}_${target.variant.variant_key}`;
    setDownloading(true);
    try {
      await downloadCompiledCard(compiled, base, format, format === "png" ? 2 : 1);
      toast({
        title: `Downloaded ${format.toUpperCase()}`,
        description: `${resolved.card_code} · ${resolved.variant_name} · ${printRarity}`,
        variant: "success",
      });
    } catch (error) {
      toast({ title: "Download failed", description: String(error), variant: "error" });
    } finally {
      setDownloading(false);
    }
  }

  const footer = (
    <>
      <span
        className="rounded-md px-2 py-0.5 text-[10px] font-bold"
        style={{
          color: RARITY_COLORS[printRarity],
          background: `${RARITY_COLORS[printRarity]}1f`,
          border: `1px solid ${RARITY_COLORS[printRarity]}55`,
        }}
      >
        {printRarity}
      </span>
      <span className="me-auto font-mono text-[11px] text-muted-foreground">
        {resolved.card_code} · frame: {pickTemplateFor(templates, resolved.frame_target, printRarity)?.template_id ?? "—"}
      </span>
      <Button variant="ghost" onPress={() => void download("svg")} isDisabled={downloading}>
        SVG
      </Button>
      <Button variant="primary" onPress={() => void download("png")} isDisabled={downloading}>
        {downloading ? "Rendering…" : "PNG 2×"}
      </Button>
    </>
  );

  const raritySelector = (
    <div className="mb-3 flex flex-wrap items-center justify-center gap-1.5">
      {RARITIES.map((rarity) => {
        const active = printRarity === rarity;
        return (
          <ToggleButton
            key={rarity}
            isSelected={active}
            onChange={(selected) => selected && setPrintRarity(rarity)}
            className="rounded-md border px-2 py-1 text-[10px] font-bold tracking-wide transition"
            style={
              active
                ? {
                    color: RARITY_COLORS[rarity],
                    background: `${RARITY_COLORS[rarity]}1f`,
                    borderColor: `${RARITY_COLORS[rarity]}88`,
                  }
                : { color: "var(--muted-foreground)" }
            }
          >
            {rarity}
          </ToggleButton>
        );
      })}
    </div>
  );

  return (
    <Modal state={modalState}>
      <ModalBackdrop>
        <ModalContainer placement="center" size="lg">
          <ModalDialog>
            <ModalHeader>
              <div className="min-w-0 flex-1 leading-tight">
                <ModalHeading className="truncate text-base font-bold">
                  {target.character.name}
                  {" · "}
                  {resolved.variant_name}
                </ModalHeading>
                {!compiled && (
                  <p className="mt-0.5 text-[11px] text-destructive">
                    No frame template available — card cannot be rendered.
                  </p>
                )}
              </div>
              <ModalCloseTrigger aria-label="Close preview">✕</ModalCloseTrigger>
            </ModalHeader>
            <ModalBody>
              {raritySelector}
              {compiled && (
                <div
                  className="mx-auto w-full max-w-md overflow-hidden rounded-xl border border-border bg-muted/40"
                  style={{ aspectRatio: `750 / ${height}` }}
                >
                  <iframe
                    title={`${target.character.character_id}:${target.variant.variant_key}`}
                    sandbox=""
                    srcDoc={previewDocument(compiled)}
                    className="h-full w-full border-none"
                  />
                </div>
              )}
            </ModalBody>
            <ModalFooter className="flex-wrap">{footer}</ModalFooter>
          </ModalDialog>
        </ModalContainer>
      </ModalBackdrop>
    </Modal>
  );
}
