/**
 * Edition = the print tier shown in the imposed bottom bar.
 * A card row carries its default edition; publishing bakes ONE artifact
 * per tier below so every bot can mint any tier of the same revision.
 */

export interface Edition {
  id: string;
  label: string;
  accent: string;
}

export const EDITIONS: Edition[] = [
  { id: "Common", label: "Common", accent: "#9ca3af" },
  { id: "Rare", label: "Rare", accent: "#38bdf8" },
  { id: "Epic", label: "Epic", accent: "#a78bfa" },
  { id: "Legendary", label: "Legendary", accent: "#fbbf24" },
];

export const DEFAULT_EDITION = "Common";

export function resolveEdition(input: string | null | undefined): Edition {
  const clean = String(input ?? "").trim();
  return (
    EDITIONS.find((e) => e.id.toLowerCase() === clean.toLowerCase()) ??
    EDITIONS[0]
  );
}
