# KRAUSE Gallery

## Stack
- Vite 5 + React 18 + TypeScript frontend
- Tailwind CSS + Lucide React icons
- Node.js + Express backend (`server/`), REST API under `/api`
- SQLite as the database — a single file under `data/`, no external DB service.
  Uses Node's built-in `node:sqlite` module (Node 22.5+), so there's no
  native module to compile — no Python/C++ build tools needed on any platform.
- Static, env-based admin login (no user table/signup — see "Admin login" below)
- Path alias `@/` → `src/`

## Running locally (without Docker)
```
npm install
npm run dev
```
- Frontend dev server: http://localhost:5173 (proxies `/api/*` to the backend)
- Backend API: http://localhost:3000
- `npm run dev` runs both concurrently (`dev:client` + `dev:server`)

On Windows, `start.bat` does the same thing end-to-end (checks Node.js, runs
`npm install`, creates `.env`, builds the frontend, starts the server) — see
the repo root.

## Running in production / Docker
```
cp .env.example .env   # edit ADMIN_USERNAME / ADMIN_PASSWORD
docker compose up -d --build
```
The app is served entirely from one container on port 3000 (Express serves
both the built frontend and the API). The SQLite database lives at
`./data/gallery.db` on the host, mounted into the container so it survives
rebuilds.

## Admin login
There is no user table / sign-up flow. The single admin account is
configured entirely via environment variables:
- `ADMIN_USERNAME` (default `admin`)
- `ADMIN_PASSWORD` (if unset, a random password is generated and printed to
  the server log on startup — set it explicitly for anything beyond local
  testing)

Login issues an httpOnly JWT cookie (`server/auth.js`), signed with
`SESSION_SECRET` (auto-generated and persisted under `data/.session_secret`
if not set explicitly).

## Data
All content (galleries, photos, portfolio, site text, gallery share links,
Google Drive tokens) lives in the SQLite file at `data/gallery.db`. The
schema is created automatically on first start (`server/db/schema.sql`).
Back up that one file to back up the whole site.

## Google Drive integration (optional)
The admin area's "Google Drive" tab lets you import photos/videos from Drive
folders. It's optional — the app works fully without it. To enable it, set
`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (OAuth 2.0 Web application
credentials from the Google Cloud Console) and register
`<your-site-origin>/api/admin/drive/oauth2callback` as an authorized redirect
URI.

## Notes
- The app uses hash-based routing (`#admin`, `#portfolio`, `#galleries`, `#about`).
- Backend routes live in `server/routes/`; the frontend talks to them through
  `src/lib/api.ts` (no direct DB access from the browser).
