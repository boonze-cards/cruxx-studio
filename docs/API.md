# Cruxx Public Creation API — v1

Token + origin guarded endpoints that serve **baked card artifacts**.

A card is one full-bleed PNG ("image", artwork baked-in by the designer) plus
one imposed bottom bar with three cells: **AREA · VARIANT · EDITION**.
Name and cardcode no longer exist as system fields.

## Model

- `characters(character_id, name, area)`
- `cards(card_id, character_id, area, variant, edition, image)` — a card row
- `revisions(rev_id, inputs, variants, engine)` — immutable published snapshot
- artifacts live in object storage at `cards/<rev_id>/<Edition>.png`,
  write-once. `rev_id = sha256(every render input incl. tier content hashes
  and the baking engine)`. Re-publishing identical inputs is a no-op.

## Auth (both endpoints)

```
Authorization: Bearer cx_<token>
```

- Missing/garbage/revoked token → **401** (malformed prefix → 400 thereinafter same code path)
- Valid token but browser `Origin` not in the portal allow-list → **403**
- Server-to-server callers (no Origin header) only need the token.

Tokens and the origin allow-list are managed in the portal's **API Console**.

---

## `GET|POST /api/create/card`

Serve **one** baked card PNG.

| Param | Values | Meaning |
|---|---|---|
| `character` | `dua-lipa` (character_id) | **required** — that character's latest published card |
| `variant` | `Neon` | that variant card (default: the character's latest published card) |
| `edition` | `Common` `Rare` `Epic` `Legendary` | tier of the revision (default `Common`) |
| `rev` | `r_…` | serve that published revision while it's still stored (bots pin the revision a copy was minted with). Unknown or wiped → the latest one. |
| `format` | `base64` | return JSON `{image_base64, …}` instead of raw PNG bytes |

**Raw PNG (default)** — `200 image/png`. Header `x-cruxx-rev-id` names the
revision served. Cached forever (`immutable`) when it is the pinned `rev`,
otherwise 300 s, because "latest" changes on republish.
**`?format=base64`** — `200` JSON:

```json
{
  "character_id": "dua-lipa",
  "card_id": "c_dua-lipa",
  "rev_id": "r_ab12…",
  "area": "Music",
  "variant": "Base",
  "edition": "Common",
  "mime": "image/png",
  "image_base64": "iVBORw0KGgo…"
}
```

Errors: `400` missing `character` · `401` token · `403` origin · `404` no
published card / edition not baked · `410` artifact missing from store.

---

## `GET|POST /api/create/drop`

Serve up to **three** baked cards combined into one transparent image
(horizontal row, 24px gutters, alternating ±24px vertical stagger).

| Param | Values | Meaning |
|---|---|---|
| `characters` | `id1,id2,id3` | default: three most-recently published characters |
| `variants` | `Base,Neon,Base` | per-slot variant, aligned with `characters` (default: each character's latest card) |
| `editions` | `Epic,Common,Rare` | per-slot tier, aligned with `characters` (default: `edition`) |
| `edition` | tier | tier for slots without their own (default `Common`) |
| `strict` | `1` | fail with `404`/`410` and `{error, slot}` if any slot can't be drawn. Without it, missing cards are silently left out. |
| `format` | `webp` | WebP instead of PNG: a fraction of the size, well under Vercel's 4.5 MB response cap |

`200 image/png` or `image/webp` (cacheable 300s), with headers
`x-cruxx-card-count` (cards drawn) and `x-cruxx-rev-ids` (their revisions,
in order). `404` when no published cards, or none of the requested ones
could be drawn.

---

## `GET /api/create/catalog`

Every **published** card, for bots to sync (not cached). Drafts, including
cards re-opened for editing, are left out until they're published again.

```json
{
  "cards": [
    {
      "card_id": "c_gal-gadot_neon",
      "character_id": "gal-gadot",
      "name": "Gal Gadot",
      "area": "Cinema",
      "variant": "Neon",
      "editions": ["Common", "Rare"],
      "rev_id": "r_ab12…",
      "active": true,
      "updated_at": "2026-10-23T03:29:13.097Z"
    }
  ],
  "count": 1
}
```

`card_id` never changes for a card, so bots key their owned copies on it.
`editions` lists the tiers baked in the current revision.

---

## `GET|POST /api/ping`

Database **keep-awake / health probe** (Bearer-token guarded, same auth rules).

```json
{ "ok": true, "took_ms": 143, "characters": 5, "cards": 5, "revisions": 2 }
```

Schedule it from a cron service (e.g. cron-job.org, which supports custom
headers) with the `Authorization: Bearer cx_…` header, any interval shorter
than your database platform's idle-sleep window. `401` on bad token —
metadata in the response doubles as a cheap health dashboard.

---

## Examples

```bash
curl -H "Authorization: Bearer cx_…" \
  "https://<host>/api/create/card?character=dua-lipa&edition=Rare"

# a character may hold several variant cards ("Base", "Neon", …);
# address one specifically — omit ?variant= for the latest publish
curl -H "Authorization: Bearer cx_…" \
  "https://<host>/api/create/card?character=dua-lipa&variant=Neon&edition=Legendary"

curl -H "Authorization: Bearer cx_…" \
  "https://<host>/api/create/drop?characters=max-verstappen,dua-lipa,mbappe"

# what the Crux bot sends: one variant + tier per slot, strict, WebP
curl -H "Authorization: Bearer cx_…" \
  "https://<host>/api/create/drop?characters=gal-gadot,gal-gadot,dua-lipa&variants=Base,Neon,Base&editions=Epic,Rare,Legendary&strict=1&format=webp"

curl -H "Authorization: Bearer cx_…" "https://<host>/api/create/catalog"
```

## Admin-only surfaces (cookie session)

| Route | Purpose |
|---|---|
| `POST /api/cards` | Open a new draft variant card for a character `{character_id, variant?, area?}` |
| `GET /api/cards/<card_id>/revisions` | Revision history of one card |
| `GET /api/cards/<card_id>/revisions/<rev_id>/<tier>` | Serve one baked historical artifact |
