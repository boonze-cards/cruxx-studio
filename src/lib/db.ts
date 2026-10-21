import postgres from "postgres";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { putObject, objectExists } from "@/lib/storage";

/**
 * Cruxx Studio — minimal data layer v1 (Postgres/Layerbase).
 *
 * A card is: character_id, area, variant, edition, image. Nothing else.
 * Revisions are the immutable published snapshots; baked artifacts live in
 * the object store under cards/<rev_id>/<Edition>.png (urls in revisions.variants).
 */

export const SCHEMA_VERSION = 1;

export const sql = postgres(process.env.DATABASE_URL ?? "", {
  max: 5,
  idle_timeout: 30,
  connect_timeout: 10,
  ssl:
    (process.env.DATABASE_URL ?? "").includes("localhost") ||
    (process.env.DATABASE_URL ?? "").includes("127.0.0.1")
      ? false
      : "require",
});

const SCHEMA = `
CREATE TABLE IF NOT EXISTS characters (
  character_id  TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  area          TEXT NOT NULL DEFAULT 'General',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cards (
  card_id       TEXT PRIMARY KEY,
  character_id  TEXT NOT NULL REFERENCES characters(character_id),
  area          TEXT NOT NULL,
  variant       TEXT NOT NULL DEFAULT 'Base',
  edition       TEXT NOT NULL DEFAULT 'Common',
  image         TEXT,
  status        TEXT NOT NULL DEFAULT 'draft',
  rev_id        TEXT,
  image_hash    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cards_character ON cards(character_id);

CREATE TABLE IF NOT EXISTS revisions (
  rev_id        TEXT PRIMARY KEY,
  card_id       TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  inputs        JSONB NOT NULL,
  variants      JSONB NOT NULL,
  engine        TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_revisions_card ON revisions(card_id);

CREATE TABLE IF NOT EXISTS api_tokens (
  token_id     TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  token_hash   TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

/* ────────────────────────── rows / helpers ────────────────────────── */

export interface CharacterRow {
  character_id: string;
  name: string;
  area: string;
  created_at: string;
}

export interface CardRow {
  card_id: string;
  character_id: string;
  area: string;
  variant: string;
  edition: string;
  image: string | null;
  status: "draft" | "published";
  rev_id: string | null;
  image_hash: string | null;
  created_at: string;
  updated_at: string;
}

export function cardKey(cardId: string, stamp: number, ext: string): string {
  return `art/${cardId}.${stamp}.${ext.replace(/[^a-z0-9]/gi, "").toLowerCase()}`;
}

/* ────────────────────────── seed ────────────────────────── */

const SEED: Array<{
  character_id: string;
  name: string;
  area: string;
  poster: string;
}> = [
  { character_id: "mbappe", name: "Kylian Mbappé", area: "Football", poster: "seed-media/posters/Kylian Mbappé Real Madrid Collector Card.png" },
  { character_id: "ab-de-villiers", name: "AB de Villiers", area: "Cricket", poster: "seed-media/posters/AB de Villiers Cricket Legend Card.png" },
  { character_id: "gal-gadot", name: "Gal Gadot", area: "Cinema", poster: "seed-media/posters/Gal Gadot Cinematic Collector Card (1).png" },
  { character_id: "max-verstappen", name: "Max Verstappen", area: "Motorsport", poster: "seed-media/posters/Max Verstappen Red Bull Racing Card.png" },
  { character_id: "dua-lipa", name: "Dua Lipa", area: "Music", poster: "seed-media/posters/Dua Lipa Neon Grunge Collector Card.png" },
];

async function seed(): Promise<void> {
  await sql.unsafe(SCHEMA);

  const [{ count }] = await sql`SELECT count(*)::int AS count FROM characters`;
  if (count > 0) return;

  for (const c of SEED) {
    await sql`
      INSERT INTO characters (character_id, name, area)
      VALUES (${c.character_id}, ${c.name}, ${c.area})
      ON CONFLICT (character_id) DO NOTHING`;

    await sql`
      INSERT INTO cards (card_id, character_id, area, variant, edition)
      VALUES (c_${c.character_id}, ${c.character_id}, ${c.area}, 'Base', 'Common')
      ON CONFLICT (card_id) DO NOTHING`;

    // Best-effort: attach the reference poster as the card's raw artwork so
    // a fresh boot renders meaningfully. If the object store isn't reachable
    // yet, the draft simply stays imageless until a designer uploads.
    try {
      const key = `art/c_${c.character_id}.seed.png`;
      if (!(await objectExists(key))) {
        const bytes = await readFile(path.join(process.cwd(), "seed-media", "posters", path.basename(c.poster)));
        await putObject(key, bytes, "image/png");
      }
      await sql`
        UPDATE cards SET image = ${key}, image_hash = NULL
        WHERE card_id = ${`c_${c.character_id}`}
          AND image IS NULL`;
    } catch {
      /* store unreachable → imageless draft */
    }
  }
}

let ready: Promise<void> | null = null;

/** Idempotent schema + seed bootstrap, safe to call anywhere. */
export function ensureDb(): Promise<void> {
  ready ??= seed().catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}
