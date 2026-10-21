/**
 * Area = the card's domain (drives the bar's icon + label cell).
 * Purpose-built single-mode registry: one icon per AREA value.
 */

const ICONS: Record<string, string> = {
  Music: "M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  Football:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 0 3.5 3.5-1.5 3.5h-4L8.5 5.5 12 2Zm0 20v-4l-3-2 1-3m7-4 2.5 2.5M3 10l4 1.5M10.5 7.5 8.5 5.5M15.5 16.5l3.5.5",
  Cricket:
    "M4 4h6v10l-3 6H4V4Zm10 2 4-4M14 6l6 2M14 6l5 5",
  Motorsport:
    "M3 4v16M21 4v16M3 4l18 8-18 0 8 8-8-16Z",
  Cinema:
    "M3 6h18v12H3V6Zm4-2v16M3 10h18M3 14h18m-10-4v8M17 10v8",
  Television:
    "M3 6h18v12H3z M8 3l4 4 4-4M12 7v11",
  Gaming:
    "M6 9h12a3 3 0 0 1 3 3v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5a3 3 0 0 1 3-3Zm1 4v3M5.5 11.5L8.5 14M15 12h.01M17.5 14h.01M13 14h.01",
  Athletics:
    "M13.5 4.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM4 21l4-6 4 2 2-6-5-3 2-4 5 2v5M12 21l3-4",
  Tennis:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM5.5 5.5l13 13M9 3.5c3 3 3 6 1.5 9.5M20.5 9c-3 3-6 3-9 1",
  Basketball:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM2 12h20M12 2c-3 3-3 17 0 20M12 2c3 3 3 17 0 20",
};

/** Deterministic dotted-rings fallback for unknown area strings. */
const FALLBACK =
  "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z";

export function areaIconPath(area: string): string {
  const clean = area.trim();
  return (
    ICONS[clean] ??
    ICONS[
      Object.keys(ICONS).find(
        (k) => k.toLowerCase() === clean.toLowerCase()
      ) ?? ""
    ] ??
    FALLBACK
  );
}

export function areaLabel(area: string): string {
  const clean = area.trim();
  return clean.length > 0 ? clean.toUpperCase() : "AREA";
}

/** Canonical area drop-down options for the editor. */
export const AREA_OPTIONS = [
  "Music",
  "Football",
  "Cricket",
  "Motorsport",
  "Cinema",
  "Gaming",
  "Athletics",
  "Tennis",
  "Basketball",
];
