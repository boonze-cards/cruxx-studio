import { deriveCardCode, type CharacterRecord, type VariantRecord } from "@/lib/svgFactory";

/**
 * Flat CSV model: one row per (character × variant). Identity columns repeat
 * across the character's variant rows; importing grouped by character_id.
 * Volatile stats (attack/defense/health/wishlist) are intentionally excluded.
 */

const COLUMNS = [
  "character_id",
  "name",
  "category",
  "tags",
  "frame_variant",
  "image_url", // character default artwork (base fallback)
  "fg_image", // showcase subject cutout
  "bg_image", // showcase close-up portrait
  "variant_key",
  "variant_name",
  "variant_image_url",
  "card_code",
  "edition",
  "frame_override",
] as const;

export const CSV_HEADER = COLUMNS.join(",");

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function serializeCsv(characters: CharacterRecord[]): string {
  const rows: string[] = [CSV_HEADER];
  for (const character of characters) {
    let tags = "[]";
    try {
      const parsed = JSON.parse(character.tags || "[]");
      tags = JSON.stringify(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch {
      /* keep raw */
    }
    for (const variant of character.variants) {
      rows.push(
        [
          character.character_id,
          character.name,
          character.category,
          tags,
          character.frame_variant,
          character.image_url,
          character.fg_image ?? "",
          character.bg_image ?? "",
          variant.variant_key,
          variant.variant_name,
          variant.image_url ?? "",
          variant.card_code ?? "",
          variant.edition ?? "",
          variant.frame_variant ?? "",
        ]
          .map((v) => csvEscape(String(v ?? "")))
        .join(",")
      );
    }
  }
  return rows.join("\n");
}

/* ---------- parsing ---------- */

function parseRow(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      fields.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  fields.push(current);
  return fields;
}

function normalizeKey(raw: string): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export interface CsvImport {
  characters: CharacterRecord[];
  errors: string[];
}

export function parseCsv(text: string): CsvImport {
  const errors: string[] = [];
  const clean = text.replace(/^﻿/, "").trim();
  if (!clean) return { characters: [], errors: ["File is empty"] };

  const lines = clean.split(/\r?\n/);
  const header = parseRow(lines[0]).map((h) => h.trim().toLowerCase());
  const col = new Map<string, number>();
  header.forEach((name, index) => col.set(name, index));
  if (!col.has("character_id")) {
    return { characters: [], errors: ["Header must include character_id"] };
  }

  const get = (row: string[], key: string) => (col.has(key) ? row[col.get(key)!] ?? "" : "");
  const grouped = new Map<string, CharacterRecord>();
  const variantSeen = new Set<string>();

  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    try {
      const row = parseRow(lines[i]);

      const characterId = get(row, "character_id").trim();
      if (!characterId) {
        errors.push(`Row ${i + 1}: missing character_id`);
        continue;
      }
      if (!col.has("variant_key") || !get(row, "variant_key").trim()) {
        errors.push(`Row ${i + 1}: missing variant_key`);
        continue;
      }

      const variantKey = normalizeKey(get(row, "variant_key"));
      const variantName = get(row, "variant_name").trim() || variantKey;

      let character = grouped.get(characterId);
      if (!character) {
        // Tags column tolerates JSON arrays or delimiter-separated values
        const rawTags = get(row, "tags").trim();
        let tags = "[]";
        if (rawTags) {
          try {
            const parsed = JSON.parse(rawTags);
            tags = JSON.stringify(
              Array.isArray(parsed) ? parsed.map(String) : [String(parsed)]
            );
          } catch {
            tags = JSON.stringify(
              rawTags.split(/[;|,]/).map((t) => t.trim()).filter(Boolean)
            );
          }
        }
        character = {
          character_id: characterId,
          name: get(row, "name").trim() || characterId,
          category: get(row, "category").trim() || "General",
          tags,
          attack: 0,
          defense: 0,
          health: 0,
          image_url: get(row, "image_url").trim(),
          fg_image: get(row, "fg_image").trim() || null,
          bg_image: get(row, "bg_image").trim() || null,
          frame_variant: get(row, "frame_variant").trim(),
          wishlist_count: 0,
          variants: [],
        };
        grouped.set(characterId, character);
      }

      const seen = `${characterId}:${variantKey}`;
      if (variantSeen.has(seen)) {
        errors.push(`Row ${i + 1}: duplicate variant ${variantKey} for ${characterId}`);
        continue;
      }
      variantSeen.add(seen);

      const variant: VariantRecord = {
        character_id: characterId,
        variant_key: variantKey,
        variant_name: variantName,
        image_url: get(row, "variant_image_url").trim() || null,
        frame_variant: get(row, "frame_override").trim() || null,
        card_code: get(row, "card_code").trim() || null,
        edition:
          get(row, "edition").trim() === ""
            ? null
            : Math.max(0, Math.round(Number(get(row, "edition")) || 0)),
      };
      if (!variant.card_code) {
        variant.card_code = deriveCardCode(
          character.name,
          character.variants.length + 1
        );
      }
      character.variants.push(variant);
    } catch (e) {
      errors.push(`Row ${i + 1}: ${String(e)}`);
    }
  }

  // Guarantee every character ends with a protected base variant
  for (const character of grouped.values()) {
    if (!character.variants.some((v) => v.variant_key === "base")) {
      character.variants.unshift({
        character_id: character.character_id,
        variant_key: "base",
        variant_name: "Base",
        image_url: null,
        frame_variant: null,
        card_code: deriveCardCode(character.name, 1),
        edition: 1,
      });
    }
    character.variants.sort((a, b) => (a.variant_key === "base" ? -1 : b.variant_key === "base" ? 1 : a.variant_name.localeCompare(b.variant_name)));
  }

  return { characters: [...grouped.values()], errors };
}
