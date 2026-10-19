# Local DB (default — a SQLite file at data/studio.db)

SVG Card Studio & Character Data Engine — serverless catalog management with a
dynamic SVG card factory, fully per the project specification.

## Run

```bash
npm install
npm run dev
```

Open http://localhost:3000 and sign in:

- **Username:** `admin`
- **Password:** `admin`

Credentials are hardcoded server-side in `src/config/auth.ts` — edit that file
to rotate them. Sessions are HMAC-signed, httpOnly cookies; every page and API
route is gated by `src/proxy.ts`.

## Database

By default the app uses a local SQLite file (`data/studio.db`, auto-created and
seeded on first boot with 12 real-world star characters + the canonical
`frame_mythic_v1` template). To switch to Turso for Vercel deployment, set:

```bash
TURSO_DATABASE_URL=libsql://<your-db>.turso.io
TURSO_AUTH_TOKEN=<your-token>
```

The same `@libsql/client` code path is used for both — no code changes needed.

## Export an `.env.local` example

```bash
cat > .env.local <<'EOF'
# Optional: override the local file DB with Turso
# TURSO_DATABASE_URL=libsql://crux-studio-yourname.turso.io
# TURSO_AUTH_TOKEN=your_jwt_auth_token

# Optional: session-signing secret (defaults to a dev constant)
# AUTH_SECRET=change-me
EOF
```

## Map

| Area | Where |
| --- | --- |
| Hardcoded credentials | `src/config/auth.ts` |
| Session tokens / cookie | `src/lib/auth.ts`, `src/proxy.ts` |
| DB client + schema + seed | `src/lib/db.ts`, `src/lib/seedData.ts` |
| SVG token factory | `src/lib/svgFactory.ts` |
| Batch ZIP/PNG export | `src/lib/exportCards.ts` (client-side) |
| Character Data Studio | `src/components/character-studio.tsx` |
| SVG Studio (editor/preview) | `src/components/svg-studio.tsx` |
| API | `src/app/api/{auth,characters,templates}` |
