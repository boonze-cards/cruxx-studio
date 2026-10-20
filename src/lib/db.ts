import { createClient, type InValue } from "@libsql/client";
import fs from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { SEED_CHARACTERS, SEED_TEMPLATES, RETIRED_TEMPLATE_IDS } from "@/lib/seedData";
import { deriveCardCode } from "@/lib/svgFactory";

const dbUrl = process.env.TURSO_DATABASE_URL ?? "file:./data/studio.db";

if (dbUrl.startsWith("file:")) {
  const filePath = dbUrl.slice("file:".length);
  const dir = filePath.includes("/")
    ? filePath.slice(0, filePath.lastIndexOf("/"))
    : ".";
  fs.mkdirSync(dir, { recursive: true });
}

export const db = createClient({
  url: dbUrl,
  authToken: process.env.TURSO_AUTH_TOKEN,
});

const SCHEMA = `
CREATE TABLE IF NOT EXISTS characters (
  character_id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT ('[]'),
  attack INTEGER NOT NULL DEFAULT (0),
  defense INTEGER NOT NULL DEFAULT (0),
  health INTEGER NOT NULL DEFAULT (0),
  image_url TEXT,
  fg_image TEXT,
  bg_image TEXT,
  frame_variant TEXT,
  artwork_variant TEXT,
  wishlist_count INTEGER NOT NULL DEFAULT (0),
  CONSTRAINT chk_characters_wishlist_count CHECK (wishlist_count >= 0)
);

CREATE TABLE IF NOT EXISTS character_variants (
  character_id TEXT NOT NULL,
  variant_key TEXT NOT NULL,
  variant_name TEXT NOT NULL,
  image_url TEXT,
  frame_variant TEXT,
  card_code TEXT,
  edition INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (character_id, variant_key)
);

CREATE INDEX IF NOT EXISTS idx_variants_character ON character_variants(character_id);

CREATE TABLE IF NOT EXISTS categories (
  name TEXT PRIMARY KEY NOT NULL,
  color TEXT NOT NULL DEFAULT '#22d3ee',
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS media (
  media_id TEXT PRIMARY KEY NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  mime TEXT NOT NULL,
  bytes BLOB NOT NULL,
  width INTEGER,
  height INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS api_tokens (
  token_id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS templates (
  template_id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  target_rarity TEXT,
  viewbox TEXT NOT NULL DEFAULT '0 0 750 1050',
  variables TEXT NOT NULL DEFAULT ('[]'),
  svg_content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
`;

/** Upsert shape shared by the seed path and the API. */
export const CHARACTER_UPSERT_SQL = `INSERT INTO characters (
        character_id, name, category, tags,
        attack, defense, health, image_url, fg_image, bg_image,
        frame_variant, artwork_variant, wishlist_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(character_id) DO UPDATE SET
        name = excluded.name,
        category = excluded.category,
        tags = excluded.tags,
        attack = excluded.attack,
        defense = excluded.defense,
        health = excluded.health,
        image_url = excluded.image_url,
        fg_image = excluded.fg_image,
        bg_image = excluded.bg_image,
        frame_variant = excluded.frame_variant,
        artwork_variant = excluded.artwork_variant,
        wishlist_count = excluded.wishlist_count`;

export function characterUpsertArgs(character: {
  character_id: string;
  name: string;
  category: string;
  tags: string;
  attack: number;
  defense: number;
  health: number;
  image_url: string;
  fg_image?: string | null;
  bg_image?: string | null;
  frame_variant: string;
  artwork_variant?: string;
  wishlist_count: number;
}): InValue[] {
  return [
    character.character_id,
    character.name,
    character.category,
    character.tags,
    character.attack,
    character.defense,
    character.health,
    character.image_url,
    character.fg_image ?? null,
    character.bg_image ?? null,
    character.frame_variant,
    character.artwork_variant ?? "",
    character.wishlist_count,
  ];
}

export const VARIANT_UPSERT_SQL = `INSERT INTO character_variants (
        character_id, variant_key, variant_name, image_url,
        frame_variant, card_code, edition, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      ON CONFLICT(character_id, variant_key) DO UPDATE SET
        variant_name = excluded.variant_name,
        image_url = excluded.image_url,
        frame_variant = excluded.frame_variant,
        card_code = excluded.card_code,
        edition = excluded.edition,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

export function variantUpsertArgs(v: {
  character_id: string;
  variant_key: string;
  variant_name: string;
  image_url: string | null;
  frame_variant: string | null;
  card_code: string | null;
  edition: number | null;
}): InValue[] {
  return [
    v.character_id,
    v.variant_key,
    v.variant_name,
    v.image_url,
    v.frame_variant,
    v.card_code,
    v.edition,
  ];
}

/** Upsert shape shared by the seed path and the API. */

let ready: Promise<void> | null = null;

/** Category registry seed: customizable accents for the studio UI. */
const CATEGORY_SEED: Array<{ name: string; color: string }> = [
  { name: "Football", color: "#22d3ee" },
  { name: "Cricket", color: "#a3e635" },
  { name: "Motorsport", color: "#fb7185" },
  { name: "Music", color: "#e879f9" },
  { name: "Film", color: "#fbbf24" },
  { name: "Actor & Producer", color: "#c084fc" },
  { name: "Athletics", color: "#34d399" },
  { name: "Tennis", color: "#38bdf8" },
  { name: "Basketball", color: "#fb923c" },
];

/** Deterministic fallback color for categories created on the fly. */
export function categoryColor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const hues = [190, 215, 265, 285, 320, 150, 170, 25];
  return `hsl(${hues[hash % hues.length]} 85% 62%)`;
}

/**
 * Make sure a category exists in the registry (auto-added when a character
 * references a new one). INSERT OR IGNORE keeps any user-customized color.
 */
export async function ensureCategory(name: string): Promise<void> {
  const clean = name.trim();
  if (!clean) return;
  await db.execute({
    sql: `INSERT INTO categories (name, color) VALUES (?, ?)
          ON CONFLICT(name) DO NOTHING`,
    args: [clean, categoryColor(clean)],
  });
}

async function initialize(): Promise<void> {
  // Detect whether the variants table predates this boot (for migration)
  const existing = await db.execute(
    `SELECT name FROM sqlite_master WHERE type='table' AND name='character_variants'`
  );
  const variantsExisted = existing.rows.length > 0;

  await db.executeMultiple(SCHEMA);

  // ---- Migration: template variable schema (custom tokens/theming) ----
  {
    const tCols = await db.execute("PRAGMA table_info(templates)");
    if (tCols.rows.length > 0 && !tCols.rows.some((c) => String(c.name) === "variables")) {
      await db.execute("ALTER TABLE templates ADD COLUMN variables TEXT NOT NULL DEFAULT '[]'");
    }
  }

  // ---- Migration: rarity is now a print option, not stored data ----
  // Older databases carried a rarity column on both tables; retire it.
  if (variantsExisted) {
    for (const table of ["characters", "character_variants"]) {
      const cols = await db.execute(`PRAGMA table_info(${table})`);
      if (cols.rows.some((col) => String(col.name) === "rarity")) {
        await db.execute("DROP INDEX IF EXISTS idx_characters_rarity");
        await db.execute(`ALTER TABLE ${table} DROP COLUMN rarity`);
      }
    }
  }

  // ---- Migration: showcase fg/bg artwork columns ----
  {
    const cols = await db.execute("PRAGMA table_info(characters)");
    if (cols.rows.length > 0) {
      if (!cols.rows.some((c) => String(c.name) === "fg_image")) {
        await db.execute("ALTER TABLE characters ADD COLUMN fg_image TEXT");
      }
      if (!cols.rows.some((c) => String(c.name) === "bg_image")) {
        await db.execute("ALTER TABLE characters ADD COLUMN bg_image TEXT");
      }
    }
  }

  // ---- Migration: drop the retired Discord-gate table ----
  await db.execute("DROP TABLE IF EXISTS login_requests");

  // ---- Category registry: seed defaults + absorb any orphan categories ----
  await db.batch(
    CATEGORY_SEED.map((c) => ({
      sql: `INSERT INTO categories (name, color) VALUES (?, ?)
            ON CONFLICT(name) DO NOTHING`,
      args: [c.name, c.color],
    })),
    "write"
  );
  const distinctCategories = await db.execute(
    `SELECT DISTINCT category AS name FROM characters`
  );
  for (const row of distinctCategories.rows) {
    const name = String(row.name ?? "").trim();
    if (name) await ensureCategory(name);
  }

  // ---- Migration: variant-ify characters that predate this schema ----
  if (!variantsExisted) {
    const { rows } = await db.execute(
      `SELECT character_id, name, image_url, frame_variant
         FROM characters`
    );
    if (rows.length > 0) {
      await db.batch(
        rows.map((row) => {
          // Rank by stable alphabetical position so codes stay deterministic
          return {
            sql: VARIANT_UPSERT_SQL,
            args: variantUpsertArgs({
              character_id: String(row.character_id),
              variant_key: "base",
              variant_name: "Base",
              image_url: (row.image_url as string) || null,
              frame_variant: (row.frame_variant as string) || null,
              card_code: deriveCardCode(String(row.name || "XX"), 1),
              edition: 1,
            }),
          };
        }),
        "write"
      );
    }

    // Retire retired frames (stat-box + unibody) and clear stale overrides
    const retiredList = RETIRED_TEMPLATE_IDS.map((id) => `'${id}'`).join(",");
    await db.execute(
      `UPDATE characters SET frame_variant = ''
        WHERE frame_variant IN (${retiredList})`
    );
    await db.execute(
      `UPDATE character_variants SET frame_variant = ''
        WHERE frame_variant IN (${retiredList})`
    );
    await db.execute(
      `DELETE FROM templates WHERE template_id IN (${retiredList})`
    );
  }

  // ---- Canonical template always present & refreshed ----
  for (const tpl of SEED_TEMPLATES) {
    await db.execute({
      sql: `INSERT INTO templates (
              template_id, name, description, target_rarity, viewbox, variables, svg_content
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(template_id) DO UPDATE SET
              name = excluded.name,
              description = excluded.description,
              target_rarity = excluded.target_rarity,
              viewbox = excluded.viewbox,
              variables = excluded.variables,
              svg_content = excluded.svg_content`,
      args: [
        tpl.template_id,
        tpl.name,
        tpl.description,
        tpl.target_rarity,
        tpl.viewbox,
        JSON.stringify(tpl.variables),
        tpl.svg_content,
      ],
    });
  }

  // ---- Fresh-DB seed (characters + variants) ----
  const charCountResult = await db.execute(
    "SELECT COUNT(*) AS n FROM characters"
  );
  const charCount = Number(charCountResult.rows[0]?.n ?? 0);

  if (charCount === 0) {
    await db.batch(
      SEED_CHARACTERS.map((c) => ({
        sql: CHARACTER_UPSERT_SQL,
        args: characterUpsertArgs({
          character_id: c.character_id,
          name: c.name,
          category: c.category,
          tags: c.tags,
          attack: c.attack,
          defense: c.defense,
          health: c.health,
          image_url: c.image_url,
          fg_image: c.fg_image ?? null,
          bg_image: c.bg_image ?? null,
          frame_variant: c.frame_variant,
          wishlist_count: c.wishlist_count,
        }),
      })).concat(
        SEED_CHARACTERS.flatMap((c) =>
          c.variants.map((v) => ({
            sql: VARIANT_UPSERT_SQL,
            args: variantUpsertArgs(v),
          }))
        )
      ),
      "write"
    );

    // ---- Sample artwork rows (fg/bg stand-ins from /seed-media) ----
    // Real cutouts get attached through the studio UI later; these keep the
    // fresh-boot roster rendering meaningful.
    const mediaCount = Number(
      (await db.execute("SELECT COUNT(*) AS n FROM media")).rows[0]?.n ?? 0
    );
    if (mediaCount === 0) {
      const seedMedia: Array<[string, string, string]> = [
        ["smp_mbappe_fg", "image/png", "seed-media/mbappe_fg.png"],
        ["smp_mbappe_bg", "image/jpeg", "seed-media/mbappe_bg.jpg"],
        ["smp_ab_fg", "image/png", "seed-media/ab_fg.png"],
        ["smp_ab_bg", "image/jpeg", "seed-media/ab_bg.jpg"],
        ["smp_gal_fg", "image/png", "seed-media/gal_fg.png"],
        ["smp_gal_bg", "image/jpeg", "seed-media/gal_bg.jpg"],
        ["smp_max_fg", "image/png", "seed-media/max_fg.png"],
        ["smp_max_bg", "image/jpeg", "seed-media/max_bg.jpg"],
        ["smp_dua_fg", "image/png", "seed-media/dua_fg.png"],
        ["smp_dua_bg", "image/jpeg", "seed-media/dua_bg.jpg"],
      ];
      for (const [mediaId, mime, rel] of seedMedia) {
        try {
          const bytes = await readFile(path.join(process.cwd(), rel));
          const { width, height } = await (async () => {
            try {
              const { default: sharp } = await import("sharp");
              const meta = await sharp(bytes).metadata();
              return { width: meta.width ?? 0, height: meta.height ?? 0 };
            } catch {
              return { width: 0, height: 0 };
            }
          })();
          await db.execute({
            sql: `INSERT INTO media (media_id, label, mime, bytes, width, height)
                  VALUES (?, ?, ?, ?, ?, ?)
                  ON CONFLICT(media_id) DO NOTHING`,
            args: [mediaId, rel.split("/").pop()?.replace(/\.[^.]+$/, "") ?? mediaId, mime, bytes, width, height],
          });
        } catch {
          /* sample asset missing → seeds still boot, cards fall back to paint */
        }
      }
    }
  }
}

/** Idempotent schema + migration + seed bootstrap, safe to call anywhere. */
export function ensureDb(): Promise<void> {
  ready ??= initialize();
  return ready;
}
