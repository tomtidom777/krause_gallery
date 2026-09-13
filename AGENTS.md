# KRAUSE Gallery — Base44 Dev Environment

## Stack
- Vite 5 + React 18 + TypeScript frontend
- Tailwind CSS + Lucide React icons
- Supabase (managed SaaS) for database, auth, and edge functions
- Path alias `@/` → `src/`

## Running locally
```
docker compose -f docker-compose.base44.yml up -d
```
- Web entry point: http://localhost:3000 (maps to Vite's 5173)
- Dev server runs from bind-mounted source with live reload

## Required secrets
- `VITE_SUPABASE_URL` — Supabase project URL (Dashboard > Settings > API)
- `VITE_SUPABASE_ANON_KEY` — Supabase anon/public key (Dashboard > Settings > API)
- Development placeholders are generated automatically; replace with real values for full functionality.
- Vite reads these from `process.env` at dev time — they are delivered via compose `env_file`.

## Notes
- `vite.config.ts` has `server.host: true` and `allowedHosts: true` to accept the preview's external hostname.
- Supabase migrations live in `supabase/migrations/` — run them in your Supabase project, not locally.
- The app uses hash-based routing (`#admin`, `#portfolio`, `#galleries`, `#about`).
