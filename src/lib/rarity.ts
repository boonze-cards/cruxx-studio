import type { CSSProperties } from "react";
import type { Rarity } from "@/lib/svgFactory";

/** Accent color + soft badge styling shared by both themes */
export const RARITY_COLORS: Record<Rarity, string> = {
  COMMON: "#8a94ad",
  UNCOMMON: "#2ee66b",
  RARE: "#3d9bff",
  EPIC: "#b26bff",
  LEGENDARY: "#ffb020",
  MYTHIC: "#ff4d6d",
};

/**
 * Short tier codes printed inside the card's rarity coin
 * (matches the reference card's "SSR" style).
 */
export const RARITY_CODES: Record<Rarity, string> = {
  COMMON: "C",
  UNCOMMON: "UC",
  RARE: "R",
  EPIC: "SR",
  LEGENDARY: "SSR",
  MYTHIC: "UR",
};

export function rarityBadgeStyle(rarity: Rarity): CSSProperties {
  const color = RARITY_COLORS[rarity] ?? RARITY_COLORS.COMMON;
  return {
    color,
    backgroundColor: `${color}1f`,
    borderColor: `${color}55`,
  };
}
