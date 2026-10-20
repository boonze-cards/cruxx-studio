# Cruxx Studio — Public Creation API

Fast card-rendering endpoints for bots (drop mints) and integrations.
Strictly guarded: **bearer token + origin allow-list**, both managed in the
studio's **API Console** panel.

- Base URL: your studio origin, e.g. `https://cruxx.yourdomain.com`
- Content type: `application/json` for requests and responses
- Card images return as **base64-encoded PNG** inside a JSON envelope

---

## Authentication

```
Authorization: Bearer cx_xxxxxxxxxxxxxxxxxxxx
```

| Rule | Detail |
| --- | --- |
| Minting | Studio → sidebar → **API Console** → *Mint token*. The secret is shown **once**. |
| Storage | SHA-256 hash only — the plaintext never lives server-side. |
| Revocation | Instant, from the console. Revoked tokens get `401`. |
| Origin guard | Browser requests (`Origin` header present) **must** match the console allow-list, else `403`. `http://localhost:*` / `~` etc. must be listed explicitly. |
| Server-to-server | No `Origin` header (curl, bots, backend jobs) → token alone suffices. |

---

## `POST /api/create/drop`

Renders a **drop sheet** — up to 3 cards side-by-side into one combined PNG.

### Request

```json
{
  "drops": [
    { "character_id": "char_kylian_mbappe", "card_type": "common" },
    { "character_id": "char_ab_de_villiers", "card_type": "rare" },
    { "character_id": "char_gal_gadot", "card_type": "mythic", "variant_key": "base" }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `drops` | array, 1–**3** items | More than 3 are truncated to the first 3 (`requested` echoes the original count). |
| `drops[].character_id` | string | Required. Must exist in the roster. |
| `drops[].card_type` | string | Print tier: `common` · `uncommon` · `rare` · `epic` · `legendary` · `mythic` (case-insensitive). Default `mythic`. Print-time only — rarity is never stored. |
| `drops[].variant_key` | string | Optional. Defaults to `base`. |

### Response `200`

```json
{
  "png": "<base64 of the combined sheet>",
  "mime": "image/png",
  "width": 2282,
  "height": 1050,
  "count": 3,
  "requested": 3,
  "cards": [
    { "character_id": "char_kylian_mbappe", "name": "Kylian Mbappé", "variant_key": "base", "card_type": "COMMON", "card_code": "KM-001" },
    ...
  ]
}
```

Sheet geometry: each card 750×1050, 16px gaps, transparent background.

---

## `POST /api/create/card`

Renders **one** card. Two mutually exclusive modes:

### Mode A — roster reference

```json
{
  "character_id": "char_kylian_mbappe",
  "card_type": "epic",
  "variant_key": "base"
}
```

### Mode B — full card schema (nothing persisted)

| Field | Type | Notes |
| --- | --- | --- |
| `name` | string | Required in mode B — printed caps on the card. |
| `category` | string | Drives the AREA cell + its icon (football ⚽ / cricket 🏏 / actor 🎥 / music / basketball, star fallback). |
| `variant_name` | string | Default `Base`. |
| `edition` | number | Default `1`; zero-padded on the card. |
| `card_code` | string | e.g. `"KM-001"`. Auto-derived from name+edition when omitted. |
| `fg_image` | string | **Subject cutout** — transparent PNG, bottom-anchored on the plaque. Accepts `/api/media/<id>`, `https://…`, or an inline `data:` URI. |
| `bg_image` | string | **Close-up portrait** duotoned into the paint. Same accepted forms; empty → paint-only montage. |
| `image_url` | string | Legacy fallback artwork (used if `fg_image` is empty). |
| `tags` | string[] | Optional catalog metadata. |
| `card_type` | string | Same tiers as the drop endpoint. |
| `theme` | object | Optional per-print restyle: any template variable — `ACCENT`, `ACCENT_2`, `ACCENT_DEEP`, `BG_TONE`, `PAPER`, `INK`, `CODE`. |

```json
{
  "name": "Kylian Mbappé",
  "category": "Football",
  "variant_name": "Base",
  "edition": 1,
  "fg_image": "/api/media/m_abc123",
  "bg_image": "/api/media/m_def456",
  "card_type": "common",
  "theme": { "ACCENT": "#b51228", "ACCENT_2": "#274a9c", "BG_TONE": "#24366e" }
}
```

### Response `200`

```json
{
  "png": "<base64>",
  "mime": "image/png",
  "width": 750,
  "height": 1050,
  "card_code": "KM-001",
  "card_type": "COMMON",
  "edition": "001"
}
```

---

## Errors

| Status | Meaning |
| --- | --- |
| `400` | Malformed body / missing fields |
| `401` | Missing, unknown or revoked bearer token |
| `403` | `Origin` header not in the allow-list |
| `404` | Unknown `character_id` |
| `409` | Character has no variants |
| `415` | (media upload) unsupported image type |
| `413` | (media upload) image over 6MB |
| `500` | Render failure — check the server log |

Non-JSON bodies → `400 Body must be JSON`.

---

## Artwork: upload + attach (admin)

Card fg/bg artwork lives **inside the studio database**.

1. Upload (admin session required):
   ```
   POST /api/media           (multipart/form-data, field "file")
   POST /api/media           (JSON: { "mime": "image/png", "data": "<base64>", "label": "mbappe-fg" })
   → { "media_id": "m_abc123", "url": "/api/media/m_abc123", "width": 1280, "height": 1560 }
   ```
   PNG · JPEG · WebP, ≤ 6MB.
2. Attach in the studio: **People & Variants → edit character → FG (subject cutout) / BG (close-up)** — paste the `/api/media/...` URL or use the Upload button.
3. Read is public (`GET /api/media/<id>`, immutable cache). Renders embed the bytes **inline as data URIs** at compile time, so bots never need media access.

---

## Operating notes (Oracle VM, 1GB RAM)

- Deployment target is a self-hosted Oracle VM — build with `npm run build` and
  run in **standalone** mode; set `NODE_OPTIONS=--max-old-space-size=512` to bound
  the JS heap.
- Card renders run **sequentially** (never parallel sharp jobs) to keep RSS flat;
  artwork references are resolved to inline data-URIs with a tiny LRU (24 entries).
- SQLite (`TURSO_DATABASE_URL=file:./data/studio.db`) keeps the whole dataset local —
  no external services required.
- Use **swap** (e.g. 2GB file) as cheap insurance for spikes.

### Quick smoke test

```sh
TOKEN=cx_xxx  BASE=https://cruxx.example.com
curl -s "$BASE/api/create/card" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"character_id":"char_kylian_mbappe","card_type":"common"}' \
  | python3 -c "import json,sys,base64; open('card.png','wb').write(base64.b64decode(json.load(sys.stdin)['png']))"
```
