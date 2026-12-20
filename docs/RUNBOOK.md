# Cruxx Studio v1 — runbook

## What this is

Minimal card engine: **one full-bleed image + one imposed bottom bar**
(AREA · VARIANT · EDITION). The designer's browser bakes every edition tier
at publish; nothing renders server-side. Postgres is the ledger, object
storage holds immutable artifacts, the API serves baked bytes.

## Store (VM — RustFS)

RustFS 1.0.x on the Oracle VM, S3 API on `:9000`, console on `:9001`
(SSH-tunnel only). Bucket: `cruxx-cards`.

```
art/<card_id>.<stamp>.<ext>    designer artwork (draft uploads)
cards/<rev_id>/<Edition>.png   baked artifacts (write-once, immutable)
```

If the bucket is lost, re-run cold-boot seeding: the seeder re-uploads the
reference posters from `seed-media/posters/` for characters with no image.

## Ledger (Layerbase Postgres)

Database: `cruxx-studio` → connection string → `DATABASE_URL`.
Schema auto-migrates on first request (`ensureDb()`):
`characters`, `cards`, `revisions`, `api_tokens`, `settings`.

## Portal (Vercel or local dev)

```bash
cp .env.example .env.local   # fill in real values
npm install
npm run dev                  # http://localhost:3127
```

Login is the local admin form only (`src/config/auth.ts`).

- **Cards panel** — roster, one image upload per card, area/variant/edition,
  live bar preview, **Publish** (bakes all 4 tiers client-side).
- **API Console panel** — mint/revoke `cx_…` tokens, origin allow-list.

Published cards are immutable: same inputs re-publish → no-op; changed inputs
→ new `rev_id` (sha256 of schema version, bar spec, card fields, image key +
hash, tier content hashes, browser engine).

## Sending cards to the bot

Publishing also sends the card to Cruxx Core, the renderer the Discord bot draws
from: the clean photo (not a baked tier), name, area and variant. Set both, or
neither to switch it off:

```
CRUXX_CORE_URL=https://<core host>     # plain http only for localhost
CRUXX_CORE_ADMIN_KEY=<CORE_ADMIN_KEY of that Core>
```

The Studio must be able to reach Core's `/internal/v1/*`. `deploy/Caddyfile` in
cruxx-core-cpp answers 403 there; `deploy/nginx.conf` lets it through.

If sending fails the publish still stands, and the card shows the reason with a
**Retry** button. Deleting a card or renaming its variant here does not remove
the old one from Core, which has no endpoint for that yet.

## Public API

See `docs/API.md` (`/api/create/card`, `/api/create/drop`, Bearer + origin).
