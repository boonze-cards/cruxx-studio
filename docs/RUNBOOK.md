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

Login is the local admin form only. Credentials come from the environment
(`src/config/auth.ts`), set in `.env.local` and in Vercel → Settings →
Environment Variables:

| Var | |
|---|---|
| `ADMIN_USERNAME` | optional, default `admin` |
| `ADMIN_PASSWORD` | required; without it login answers `503` |
| `AUTH_SECRET` | required, 32+ random characters (`openssl rand -base64 48`); signs session cookies. Changing it signs everyone out. |
| `DATABASE_URL` | Layerbase Postgres |
| `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` | RustFS / S3 |

The public `/api/create/*` and `/api/ping` routes only need a `cx_` token,
so bots keep working even when login isn't configured.

- **Cards panel** — roster, one image upload per card, area/variant/edition,
  live bar preview, **Publish** (bakes all 4 tiers client-side).
- **API Console panel** — mint/revoke `cx_…` tokens, origin allow-list.

Published cards are immutable: same inputs re-publish → no-op; changed inputs
→ new `rev_id` (sha256 of schema version, bar spec, card fields, image key +
hash, tier content hashes, browser engine).

## Public API

See `docs/API.md` (`/api/create/card`, `/api/create/drop`, `/api/create/catalog`, Bearer + origin).
