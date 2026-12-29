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
- Tests: `npm test` (Node's built-in `node:test`, no extra dependencies) —
  API tests in `test/api.test.js` against the real Express app
  (`server/app.js`, split from `server/index.js` so tests can import it
  without binding a port or starting the Drive auto-sync), each run on a
  throwaway temp data directory.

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

### Windows helper scripts
- `docker_build.bat` — local sanity build (`docker build`), checks Docker
  Desktop is installed and running first. Requires Docker locally. Tags the
  image both `krause-gallery:local` and `krause-gallery:<version>` (read
  from `package.json`).
- `docker_deploy.bat` — deploys to a remote server over SSH (e.g. one
  reachable via Tailscale), without needing Docker installed on the Windows
  machine at all: it clones/pulls the repo on the server and runs
  `docker compose up -d --build` there. Configure the target once in
  `deploy.env` (copy from `deploy.env.example`) — `REMOTE_HOST`,
  `REMOTE_USER`, `REMOTE_DIR`, `REMOTE_SSH_PORT`. Requires SSH key-based
  login to the server already working, and git + Docker + the Docker
  Compose plugin installed there (the script checks and tells you what's
  missing rather than installing anything remotely for you).
- `docker_push.bat <registry-host:port>` — alternative to `docker_deploy.bat`:
  builds *locally* (run `docker_build.bat` first) and pushes the finished
  image to a Docker registry instead of building on the server. Tags and
  pushes both `:<version>` and `:latest`, both derived from the local
  `:<version>` image (there's no separate local `:latest` build). The
  registry can be anything reachable from this machine, e.g. a self-hosted
  registry on a Tailscale server (`100.x.x.x:5000`); for an HTTP (non-TLS)
  registry, add it under Docker Desktop -> Settings -> Docker Engine ->
  `"insecure-registries"` first. Useful as a Windows shortcut with the
  registry baked into the target, e.g. a `.lnk` named
  `docker_push.bat - 100.68.13.43_5000.lnk` whose target is
  `"...\docker_push.bat" 100.68.13.43:5000`.
- `docker-compose.image.yml` — the receiving side of `docker_push.bat`: same
  env vars and volumes as `docker-compose.yml`, but `image: <registry>/krause-gallery:...`
  instead of `build: .`. On the server, use this file instead of
  `docker-compose.yml` (`docker compose -f docker-compose.image.yml pull &&
  docker compose -f docker-compose.image.yml up -d`) — defaults to always
  pulling `:latest`, or pin an exact version via `GALLERY_IMAGE` in the
  server's `.env`.
- **GitHub Container Registry (automatic)** — `.github/workflows/docker-publish.yml`
  builds and pushes `ghcr.io/tomtidom777/krause-gallery:latest` (plus a
  `sha-<commit>` and `<branch>` tag for pinning/rollback) on every push to
  *any* branch, and on demand from the Actions tab. Typecheck, build and
  `npm test` run first — a failing test pushes nothing. Deliberately
  "last push wins": an unmerged branch push also becomes `:latest` and is
  picked up by a server/Watchtower following it (the owner's explicit
  choice — pin `GALLERY_IMAGE` to a `sha-…`/`main` tag to opt out). Use it on the server via
  `GALLERY_IMAGE=ghcr.io/tomtidom777/krause-gallery:latest` with
  `docker-compose.image.yml` (and Watchtower below) instead of building or
  running `docker_push.bat` locally. The package is private by default:
  either set it to public (GitHub → Packages → krause-gallery → Package
  settings → Change visibility) or `docker login ghcr.io` on the server
  with a personal access token that has `read:packages` (Watchtower reads
  the same `~/.docker/config.json` if it's mounted into its container).
- `docker-compose.watchtower.yml` — optional auto-update companion to
  `docker-compose.image.yml`: a [Watchtower](https://containrrr.dev/watchtower/)
  container that polls the registry (hourly by default) and automatically
  pulls + recreates `krause-gallery` whenever `docker_push.bat` pushes a
  new `:latest` image, so a server-side `docker compose pull && up -d`
  after every push is no longer needed. Add it as its own stack in Dockge
  (or `docker compose -f docker-compose.watchtower.yml up -d` directly) —
  it only touches containers carrying the
  `com.centurylabs.watchtower.enable=true` label (already set on
  `krause-gallery` in `docker-compose.image.yml`), never other containers
  on the same host. Requires `GALLERY_IMAGE` to stay on `:latest` (the
  default) rather than a pinned version, since Watchtower detects updates
  by that tag's digest changing. Also exposes an HTTP trigger endpoint
  (`WATCHTOWER_HTTP_API_UPDATE`) for near-instant updates instead of
  waiting for the poll — see the comments in the compose file for wiring
  it into `docker_push.bat`.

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
schema is created automatically on first start (`server/db/schema.sql`),
and any columns added by later versions are migrated in automatically
(`ensureColumn` in `server/db.js`).

Every server start also copies the existing `gallery.db` (if any) to
`data/backups/gallery-<timestamp>-<uuid>.db` **before** running the schema/
migrations (`server/lib/backup.js`) — a cheap safety net so a bad deploy
can be rolled back by hand. Throttled to at most once per 10 minutes (so
restarting the dev server repeatedly doesn't spam backups) and keeps only
the most recent 20 automatically.

Cover images uploaded from the admin's own PC are stored as plain files
under `data/uploads/` and served publicly at `/uploads/<file>`
(`server/routes/uploads.js`, also used for the favicon and site logo
uploads in Admin → Startseite → "Branding") — capped at 100 MB per file
(multer's `limits.fileSize`; raise it there if that's ever not enough).
Back up the whole `data/` directory (not just
`gallery.db`) to back up the whole site. In Docker, point `DATA_HOST_DIR`
(docker-compose.yml) at whatever host path/disk should hold it — defaults
to a `data` folder next to `docker-compose.yml`.

Gallery photos/videos uploaded from the admin's PC (parallel to, and mixed
freely with, Google Drive-sourced media in the same gallery) live under a
separate root — `MEDIA_DIR` (default `data/media`) — one subfolder per
gallery, created on first upload and named from whatever of the gallery's
name/venue/date is set plus a UUID (e.g. `KJAZZO+Theaterstübchen+2026-09-06+<uuid>`,
or just `KJAZZO+2026-09-06+<uuid>` without a venue). Served publicly at
`/media/<folder>/<file>`; deleting a photo or a whole gallery cleans up the
corresponding file(s)/folder (`server/lib/media.js`). In Docker, point
`MEDIA_HOST_DIR` (docker-compose.yml) at whatever host path/disk should
hold the originals — kept separate from `data/` since it can grow large.

For a PC-uploaded photo, a resized JPEG preview (max 1600px on the long
edge) is generated alongside the untouched original on upload
(`createImagePreview()` in `server/lib/media.js`, using `jimp` — a pure-JS
image library with no native/`node-gyp` build step, matching this
project's "no Python/C++ build tools" constraint) and used as
`gallery_photos.preview_url`; `original_url` keeps pointing at the raw
upload (used for the lightbox and ZIP/single-photo downloads). Without
this, the masonry grid was loading full camera-resolution files (easily
several MB each) just to render thumbnail-sized crops, which is what made
a gallery full of PC-uploaded photos take forever to load. If the file
can't be decoded as an image, `preview_url` just falls back to the
original itself, same as before this existed. Videos are left alone
(their `preview_url` still points at the raw video file, used as the
`<video>` poster attribute — no thumbnail generation for those).

Preview generation for a *batch* upload (`POST
/admin/galleries/:id/media-upload`, `AdminPhotos.tsx`'s "Dateien
hochladen") happens in the background, after the request already
responded — not per-file inline before responding. Every uploaded photo
row is inserted immediately with its own original as an interim
`preview_url` (the exact same fallback already used for an undecodable
file), the response goes out right away, and
`generatePreviewsInBackground()` (`server/lib/media.js`, bounded to 2
files at a time) then resizes each one and `UPDATE`s its `preview_url`
once ready — self-correcting from the grid's point of view, same pattern
as the Drive thumbnail fallback below. This matters because decoding a
full camera-resolution JPEG with `jimp` (pure-JS, no native codec) takes
several real seconds per photo; doing that inline for a whole folder's
worth of photos in one request used to make the response itself slow
enough to trip a reverse proxy's own gateway timeout (a 504 in the admin
UI) well before the actual upload transfer was ever the bottleneck — a
30-photo/50 MB batch that used to take 4+ minutes to respond now responds
in under a second, with the resized previews trickling in over the
following ~30s. The batch endpoint's own file-count cap
(`mediaUpload.array('files', ...)`) is 300, not 50, so a full event
shoot's worth of photos fits in one upload.

Both the gallery photo manager (`AdminPhotos.tsx`) and the portfolio list
(`AdminPortfolio.tsx`) support selecting several items via checkbox (plus a
"Alle auswählen" toggle) and removing them all in one request
(`DELETE /admin/galleries/:id/photos` / `DELETE /admin/portfolio/images`,
both taking a JSON array of ids) rather than one confirm + one request per
item. `AdminPhotos.tsx`'s photo-list refresh after any mutation
(add/delete/reorder/watermark toggle) deliberately never toggles the
`loading` flag — doing so used to collapse the whole (possibly long,
scrolled-into) list down to a one-line placeholder and back on every single
click, which reset the scroll position of the dialog to the top each time.
`loading` is now set only for the true initial fetch.

## Gallery visibility
Each gallery has two independent flags:
- `published` — is it live at all? A draft (`published: false`) is never
  reachable by visitors, only in the admin.
- `unlisted` — hide it from the public galleries overview while still being
  reachable via its share link (Admin → Galerien → "Link erstellen") or its
  raw ID. Use this for privately shared client galleries. Gallery IDs are
  random UUIDs and are never exposed in a public listing, so this is safe
  even without a password; add a gallery password too for stricter access
  control.

The share password's plaintext is stored alongside its bcrypt hash
(`gallery_secrets.password_plain`) so the admin can view it again later —
click the lock icon next to a protected gallery in Admin → Galerien to
reveal/copy it (`GalleryRow` in `Admin.tsx`). This is deliberately different
from `ADMIN_PASSWORD` (the site login), which stays hash-only and
non-recoverable: a gallery share password is a lightweight client-facing
access code, not a real account credential, and platforms like this
commonly let the owner look it back up. The plaintext column is only ever
selected by the admin list query (`ADMIN_GALLERY_SELECT` in
`server/routes/galleries.js`); every public gallery endpoint uses the plain
`GALLERY_SELECT` instead, so `mapGallery()`'s `password` field is always
`null` there. A gallery whose password was set before this feature shipped
has no stored plaintext — the admin UI says so and the password must be
re-set once (Bearbeiten → Passwortschutz) to make it visible. The same
stored password is also shown in the gallery's own edit dialog
(`AdminGalleryModal.tsx`, "Aktuelles Passwort" with an eye toggle and a
copy button) — before that, the dialog only offered setting a *new*
password, so the admin had no way to look up the current one from the
gallery's settings.

The site's own `ADMIN_PASSWORD` also works as a master key on any gallery's
password-unlock screen, on top of that gallery's own share password
(`POST /galleries/:id/unlock` in `server/routes/galleries.js`, both checked
unconditionally so a wrong guess takes the same time either way via
`timingSafeEqual`, `server/auth.js`). Lets the admin open/preview any
protected gallery — e.g. from a phone, without being logged into the full
admin panel — without having to know or look up that specific gallery's
password. Unlocking this way is never logged to the activity feed, since
it's definitionally the site owner just previewing — unlike unlocking with
the gallery's own real password, which *is* logged regardless of whether
the admin happens to be logged in at the time (e.g. to confirm a password
they just set actually works) — only the master-password shortcut itself
is excluded, not "any unlock while an admin session cookie is present".

The password and share-link reveal panels below a `GalleryRow` (and the
row's own action buttons) live in a `flex` container, not a CSS grid —
`md:col-span-2` on those panels was a no-op there and made them render as
a tiny squeezed sibling instead of their own full-width row. Fixed by
adding `md:flex-wrap` to the row container and `w-full` to the panels,
which reliably forces a line break in a flex-wrap row regardless of how
much space the preceding siblings used.

## Gallery order
Admin → Galerien → "Reihenfolge bearbeiten" (`AdminGalleryOrder.tsx`)
switches the list into a sort mode: drag & drop at the grip (desktop),
arrow buttons + "an den Anfang" (touch), and one-click presets (created
newest/oldest first, gallery date newest/oldest first, name A–Z). Every
change is saved at once with the full id list
(`PUT /admin/galleries/order`, registered before `/galleries/:id`) into
`galleries.sort_order`. The same order drives the admin list *and* the
public galleries overview (`GALLERY_ORDER` in `server/routes/galleries.js`:
`sort_order`, then event date desc). A new gallery is inserted at the very
front. On the first boot after this shipped, `sort_order` was seeded from
the previous order (event date, newest first — `server/db.js`), so nothing
moved until the admin reorders.

## Gallery cover images
Covers can be set three ways in the admin gallery dialog (`CoverImagePicker`):
a pasted URL, a file uploaded from the admin's PC, or a Google Drive photo.
Leaving it empty is also a valid choice — by default the site then renders
an automatically generated gradient banner with the gallery's name, venue
and year instead of a blank placeholder (`src/components/CoverBanner.tsx`).

That fallback banner can be turned off per gallery with the "Generiertes
Banner … verwenden" checkbox right below the cover picker
(`galleries.auto_cover_banner`, default on). Turned off, an empty cover
falls back to the gallery's own first photo instead of the banner — useful
once a gallery actually has photos and a real thumbnail is preferred over
a generic name/date graphic. This fallback is computed fresh on every
read (`display_cover_url` in `mapGallery()`, backed by a `first_photo_url`
subquery in `GALLERY_SELECT`/`ADMIN_GALLERY_SELECT`,
`server/routes/galleries.js`) rather than stored, so it always reflects
the gallery's current photos — e.g. it clears itself back to '' (banner)
if that first photo is later deleted and the banner is on, or updates to
whatever is now first if the banner is off. Every gallery-cover render
(`GalleryCard` in `Portal.tsx`, the admin gallery list thumbnail) uses
`display_cover_url`, not the raw `cover_url`; only the admin edit dialog
itself (`AdminGalleryModal.tsx`) reads/writes the raw `cover_url`, so
setting an explicit cover is unaffected by this toggle either way.

Turning the banner off on a gallery with **no photos yet** has nothing to
fall back to, so the banner keeps showing regardless — `CoverImagePicker`
calls this out explicitly (an amber note under the checkbox) instead of
silently looking like the toggle did nothing, since that's exactly what a
0-photo gallery with the banner disabled looks like from the outside.

The public gallery-overview card (`GalleryCard` in `Portal.tsx`) shows the
banner's own centered name/venue/year lettering (`CoverBanner`'s default
`showText`) when it's the fallback being used — not just a blank gradient.
The card's own bottom-overlay caption (name, date/venue, description,
"Galerie ansehen" link) still renders underneath regardless of cover type,
so a banner-covered card does show the name twice (centered on the banner,
and again in the caption) — an accepted bit of redundancy in exchange for
the banner actually delivering the "Name/Ort/Jahr" its own checkbox label
promises, rather than only showing that lettering in the admin dialog's
own preview (`CoverImagePicker`) and nowhere the visiting public actually
sees.

## Cover crop ("Zuschneiden & bearbeiten")
Every image picked as a gallery cover (PC upload, Drive pick) first opens
`CoverCropEditor.tsx`: a fixed **4:5** frame — the exact format of the
public gallery card (`GalleryCard` in `Portal.tsx`) — with drag to move,
zoom (slider, mouse wheel, two-finger pinch), rotate 90° left/right,
mirror, and brightness/contrast/saturation sliders, plus an optional
preview of the card's own name/date caption. "Ohne Zuschnitt übernehmen"
uses the image as it is. The result is rendered client-side on a
`<canvas>` (max 1200×1500 JPEG, smaller if the source has fewer pixels;
`ctx.filter` for the adjustments, with a manual pixel fallback for Safari
< 18) and uploaded via `/api/admin/uploads` like any cover — no server-side
image processing. Foreign image URLs are loaded through
`/api/download-proxy` (`toFetchable()`) so the canvas isn't tainted.

The crop is non-destructive: `galleries.cover_source_url` keeps the
uncropped original (a PC file is uploaded once as that original) and
`galleries.cover_crop` the editor settings (JSON, sanitised by
`normalizeCrop()` in `server/routes/galleries.js`), so "Zuschneiden &
bearbeiten" under the cover preview reopens the editor exactly where it
was left. A cover set without cropping (pasted URL, "Ohne Zuschnitt")
clears both; an unrelated gallery edit keeps them. Previously rendered
crops stay in `data/uploads/` (not cleaned up).

## Google Drive integration (optional)
The admin area's "Google Drive" tab lets you import photos/videos from Drive
folders. It's optional — the app works fully without it.

1. `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` — OAuth 2.0 Web application
   credentials from the Google Cloud Console. Register
   `<your-site-origin>/api/admin/drive/oauth2callback` as an authorized
   redirect URI. Required to connect a Drive account at all.
2. `GOOGLE_API_KEY` — a plain API key (Cloud Console -> Credentials ->
   "Create Credentials" -> "API key"), separate from the OAuth credentials.
   Powers the native Google Picker popup (`src/lib/googleDrivePicker.ts`)
   used everywhere a Drive folder or photo/video is picked in the admin
   area — without it, Drive connects fine but the folder/file picker
   buttons show an error telling you it's missing.

Every Drive `files.list` call requests `supportsAllDrives`/
`includeItemsFromAllDrives` (`server/routes/drive.js`), so content in a
Shared Drive works the same as content in the connected account's own My
Drive.

If the native Picker fails to open (missing/invalid `GOOGLE_API_KEY`, or
the Picker API not enabled for the Cloud project), every picker button
automatically falls back to a classic folder-tree picker
(`DriveFolderPicker.tsx`) that only needs the OAuth connection — Drive
import still works without `GOOGLE_API_KEY` at all, just with a plainer
UI. It's a real hierarchical browser: starting at Drive root (plus any
Shared Drives the account belongs to, listed as extra top-level entries —
a Shared Drive's own id doubles as its root folder's id for Drive API
purposes), each click into a subfolder descends one level with a
breadcrumb trail to jump back up (`GET /admin/drive/folders?parent_id=...`
in `server/routes/drive.js`, one level of subfolders at a time — not a
single global flat list of every folder in the account, which is what
this replaced).

When adding photos/videos to a gallery or the portfolio, this picker lets
you check several files in the current folder and add them all in one go
(`multiple` prop, checkbox list). The cover image picker
(`CoverImagePicker.tsx`) keeps single-selection only, since a gallery has
exactly one cover. `DriveFolderPicker.tsx` also has a `mode="folder"`
variant (`onPickFolder`) that reuses the same tree navigation but to link
a folder itself rather than pick files inside it — used by the "linked
Drive folders" feature below.

### Linked Drive folders (dynamic, auto-syncing)
A gallery can mirror several Google Drive folders at once, managed in its
"Fotos"-Dialog (`AdminPhotos.tsx`, "Verknüpfte Drive-Ordner" section) —
add via the folder-tree picker, see each linked folder's last-sync time,
manually re-sync one or all of them, or unlink one (`gallery_drive_folders`
table; `GET/POST /admin/galleries/:id/drive-folders`,
`POST .../drive-folders/:folderRefId/sync`,
`DELETE .../drive-folders/:folderRefId`).

It's a real *mirror*, not a one-shot import: `server/lib/driveSync.js`'s
`syncDriveFolder()` diffs a folder's current Drive contents against what
was previously imported *for that specific folder link*
(`gallery_photos.drive_folder_ref_id`) — new files are added, and files no
longer in Drive are removed from the gallery again. This runs automatically
in the background every ~15 minutes for every linked folder across every
gallery (`server/lib/driveAutoSync.js`, started from `server/index.js`),
in addition to the manual "jetzt synchronisieren" buttons, which call the
same function. Unlinking a folder ("abmelden") deletes the photos it
mirrored in too — the source and its content are meant to be gone
together, not just future syncing stopped.

Only photos actually inserted *by a given folder link* are ever touched by
that link's sync or unlink — a manually pasted URL, a PC upload, or an
individually Drive-picked file (`drive_file_id` set but
`drive_folder_ref_id` left `NULL`) is never auto-removed or swept up by an
unlink, regardless of which Drive file it happens to point at. Drive-synced
photos show a small Drive icon next to their title in the admin photo list
(`GalleryPhoto.drive_synced`, derived from `drive_file_id` being set) so
it's clear at a glance which ones are live-managed.

This superseded the older one-folder-per-gallery model
(`galleries.drive_folder_id`, a single insert-only sync with no removal or
visibility into what was linked) — that column is kept for backward
compatibility but no longer written to; any gallery that had it set is
migrated forward into a `gallery_drive_folders` row on first boot after
upgrading (`server/db.js`), with its already-imported photos tagged with
`drive_file_id` (so a resync never re-imports them as duplicates) but
deliberately left without `drive_folder_ref_id` (so they're never
retroactively swept into auto-removal by a mirror they didn't ship with).

### Local cache of Drive originals
Full-resolution Drive images (the "original" size used for lightbox
viewing/downloads — not thumbnails, which stay uncached and come straight
from Drive's own CDN) are cached to disk on first view
(`server/lib/driveCache.js`, wired into the `/api/drive/image` proxy in
`server/routes/drive.js`). This is what actually makes lightbox
viewing/repeat downloads fast and reliable, since Drive's API itself can be
slow and rate-limited. Bounded by a configurable quota
(`site_settings.drive_cache_quota_mb`, editable as a GB slider in the
admin's "Google Drive" tab, `AdminDriveCache.tsx`) and enforced via LRU
eviction — each cached file's mtime is bumped on every read, so adding a
new file past the quota evicts the least-recently-used ones first. Purely
a cache: safe to clear (a button for that is right there in the admin UI)
or delete the whole folder, it rebuilds itself from Drive automatically.
Lives at `data/drive-cache/` by default; in Docker it's its own mountable
volume via `DRIVE_CACHE_HOST_DIR` (`.env`), same pattern as `MEDIA_HOST_DIR`.

**Videos/audio from Drive stream, they're never buffered whole.** The
full-size path forwards the browser's `Range` header to Drive and pipes the
response straight through (206 + `Content-Range`), so a video starts
playing and can seek immediately — it used to download the entire file
into server memory before sending the first byte. Meanwhile
`cacheInBackground()` (`server/lib/driveCache.js`, one download per file,
streamed to `<id>.part` then renamed, skipped if larger than the quota)
fills the disk cache, and every cache hit is served with `res.sendFile`
(Range support, no memory buffering — `cachedFileIfExists()`). Photos
without a `Range` request keep the old buffer-and-cache path. Covered by
the "drive video proxy" API test (mocked Drive `fetch`).

Thumbnails are handled entirely separately in that same proxy and never
require Drive to be "connected" at all — they come from Google's public,
unauthenticated thumbnail endpoint (`drive.google.com/thumbnail?id=...`),
retried once on failure and, if that keeps failing, falls back to the
authenticated Drive API's own `thumbnailLink` metadata field. This matters
because a burst of many thumbnails at once (e.g. right after syncing 50+
photos from a linked folder) or a file whose thumbnail Drive hasn't
finished generating yet can transiently fail — and because that endpoint
doesn't need our OAuth token at all, thumbnails must never depend on
`getValidAccessToken()` succeeding (a bug fixed after it caused every
thumbnail to break at once whenever the Drive token happened to be stale).

If even the authenticated `thumbnailLink` lookup comes back empty — Drive
genuinely hasn't generated *any* thumbnail for this file yet, which can lag
well behind the file itself already being fully readable, especially
across a large batch synced in all at once (e.g. an entire freshly-shot
event's worth of photos landing in a linked folder together) — there's a
last-resort third tier: fetch the full original via the same authenticated
endpoint the full-size/lightbox path already uses (guaranteed to work,
since it doesn't depend on any thumbnail having been generated) and serve
that as the "thumbnail" instead of a broken-image icon. Bigger than a real
thumbnail and gets disk-cached like any other full image (sharing the same
per-`file_id` cache as the full-size path above, `server/lib/driveCache.js`)
so that the *next* thumbnail request for this file hits the cache instead
of repeating this whole slow chain — that repeat-every-page-load behavior
used to be the main reason a gallery full of just-synced photos took
forever to load. It still self-corrects to a proper small thumbnail once
Drive catches up: a cache hit always tries one quick (no-retry-delay)
request to the real public thumbnail endpoint first, and only falls back
to serving the cached file if that fails.

## Photo quality in the grid vs. the lightbox vs. downloads
Every gallery page shows a small dismissible-by-collapse info line near the
top ("Fotos in reduzierter Qualität", an `Info` icon + one-line label that
expands into a short explanation on click — not a hover-only tooltip, since
this is public-facing and has to work on mobile) explaining that photos
load in reduced resolution for speed, full quality is one tap away in the
lightbox, and downloads are always full quality regardless.

The masonry grid itself already only ever used `preview_url` (see "Data"
above). The lightbox (`Lightbox` in `GalleryView.tsx`) used to load
`original_url` directly for its main image — full camera resolution, no
different from a download, just to look at one photo full-screen. It now
opens with the same `preview_url` the grid just used (already in the
browser's cache in the common case: open a photo from the grid you were
just looking at), with a "Volle Qualität anzeigen" button (bottom-right of
the image, `Maximize2` icon) that swaps the `<img>` `src` to `original_url`
on demand — a one-way switch per photo (resets when you navigate to the
next/previous photo, tracked by `photo.id`). While the larger file is
loading, the button itself switches to a spinner + "Lädt Originalqualität
…" label (not just a generic overlay) and stays in that state — and stays
*mounted* — until the `<img>`'s `onLoad` actually fires for the original;
it's only removed from the DOM once the load is genuinely done, not the
instant it's tapped. That distinction mattered in practice: on a slow
connection with no visible feedback at all, the wait looked indistinguishable
from the lightbox having silently closed, and conditionally unmounting the
button synchronously on tap was close enough to that same moment that it
looked like tapping it had closed the lightbox outright. Downloads
(single-photo, ZIP) were already always `original_url` and are untouched by
any of this.

The Portfolio grid (`PortfolioSection.tsx`) has no lightbox at all (just a
masonry grid with a CSS hover-scale effect, no separate full-size view), so
there's only one image per entry (`portfolio_images.image_url`) rather than
a preview/original pair like galleries. A Drive-picked Portfolio photo
already used the Drive *thumbnail* endpoint for `image_url` (both the
native-picker and classic-picker add flows in `AdminPortfolio.tsx`), but a
PC-uploaded one went straight through the generic `/api/admin/uploads`
endpoint with no resizing at all — full, untouched camera resolution in
the grid. Fixed with a dedicated `POST /admin/portfolio/upload`
(`server/routes/portfolio.js`, `adminPortfolioApi.upload()`) that runs the
same `createImagePreview()` resize used for gallery photos and returns
*that* as `image_url`, deleting the raw upload afterward since nothing
references it (no original/full-quality concept exists for Portfolio,
unlike galleries). The generic `/api/admin/uploads` endpoint itself is
untouched — it's still shared with cover images, the favicon and the site
logo, which must stay full-resolution.

Videos (MP4, MOV, WebM, M4V) can be uploaded from the PC into the
portfolio too: `POST /admin/portfolio/upload` stores them untouched and
answers `media_type: 'video'` (audio/video are recognised by mime type *or*
extension, and a known audio/video extension is kept as is, since browsers
label `.m4a` as `video/mp4`). Before uploading a video, the admin's browser
grabs a still frame (`captureVideoFrame()`), which is uploaded as its
`image_url` title image (changeable via "Titelbild festlegen"). The upload
uses XHR (`adminPortfolioApi.upload(file, onProgress)`) so a large video
shows a percentage.

**No file size limit** on the portfolio upload and the gallery media
upload (`media-upload`) — the owner's own admin uploads, and showreels can
be several GB. `server/index.js` also sets `server.requestTimeout = 0`,
since Node otherwise aborts any request after 5 minutes, which would cut
off a big upload on a home connection. A reverse proxy in front can still
impose its own limit (e.g. nginx `client_max_body_size`, Cloudflare's
100 MB request body limit on the Free plan); a 413 from it is shown as
such in the portfolio upload. The generic `/api/admin/uploads` (covers,
favicon, logo) keeps its 100 MB cap.

## Portfolio folders and captions
The portfolio can optionally be split into folders (`portfolio_folders`,
plus a nullable `portfolio_images.folder_id`), e.g. "Video", "Konzerte",
"Porträts". Publicly (`PortfolioSection.tsx`) they show as a **tab bar**
above the grid: each non-empty folder with its count · "Weitere" for
entries in no folder — the bar only appears with at least two things to
choose. There is deliberately **no "Alle" tab** (the owner's choice): the
first folder opens by default, so photos and videos never mix in one view.
Without the bar (zero or one folder in use) everything shows at once. A
view that contains only videos (e.g. a "Video" folder) switches to a
showreel layout: large 16:9 players in one/two columns instead of tiles.

Every entry has a public **caption** (`portfolio_images.caption`) shown
under it: the first line as the main text (who), further lines smaller
(where/what). It's separate from `title`, which stays an internal name
(usually the file name) and is never shown to visitors — reusing `title`
would have published every existing entry's file name. Edited inline in
the admin list (saved on blur).

Admin (`AdminPortfolio.tsx`): a sticky folder chip bar above the list
("Alle" · folders · "Ohne Ordner" · "+ Neuer Ordner"). Click a chip to
filter the list; new entries (PC upload, Drive, URL) land in the open
folder. Drag an entry by its grip onto a chip to move it (the whole
selection if it's selected), onto "+ Neuer Ordner" to create a folder and
move it in, or onto another entry to reorder; drag a folder chip onto
another to reorder folders. Touch fallback: ↑/↓ buttons and "In Ordner
verschieben …" for the selection. Rename/move/delete for the open folder
sit under the bar; deleting a folder never deletes entries (they go back
to "Ohne Ordner"). API: `POST/PUT/DELETE /admin/portfolio/folders[/:id]`,
`PUT /admin/portfolio/folders/order`, `PUT /admin/portfolio/images/folder`
and `PUT /admin/portfolio/images/order` (both registered before
`/images/:id`).

`html`/`body` use `overflow-x: clip` (with `hidden` as fallback) rather
than plain `hidden`: `hidden` turned them into scroll containers, which
silently disabled every `position: sticky` on the page.

## Downloads
"Alle herunterladen"/"Auswahl herunterladen" in a gallery (`GalleryView.tsx`)
and "Alle herunterladen" in the favorites view (`FavoritesView.tsx`) bundle
every selected file into a single ZIP archive client-side
(`downloadFilesAsZip()` in `src/lib/downloads.ts`, using `jszip`) and trigger
exactly one browser download — one progress bar that fills up as files are
fetched, then a short "ZIP wird erstellt …" step while the archive is
assembled, rather than a flood of individual downloads that most browsers
throttle/block past the first one or two, or a barrage of images trickling
in one by one. The single-photo download button in the lightbox is
unaffected — it always downloaded just that one file directly and still
does.

An earlier version of this ZIP feature fetched every photo's bytes with a
plain client-side `fetch()`, which silently dropped any photo whose
`original_url` pointed at a different origin than the site itself — an
admin-pasted external URL, or a pre-relative-URL-fix absolute Drive link —
since `fetch()` enforces CORS and most foreign hosts don't send the headers
needed to allow it (a plain `<a href>` download, unaffected by CORS, is what
made the single-photo/lightbox download always work regardless). Fixed by
adding a same-origin escape hatch: `GET /api/download-proxy?url=...`
(`server/routes/downloadProxy.js`) fetches the real file *server-side* --
where CORS doesn't apply at all -- and streams it back same-origin, so the
browser's `fetch()` never talks to a foreign origin directly. `downloads.ts`
routes through it automatically (`toFetchable()`) for any URL that isn't
already same-origin; local media/uploads and the Drive image proxy (already
same-origin) skip it entirely. The proxy only allows `http(s)` targets and
resolves+rejects any hostname/IP that's loopback/private/link-local first
(basic SSRF guard, since the `url` query param is otherwise attacker-
controlled), caps the streamed size at 200 MB, and times out after 20s. A
photo whose fetch still fails outright (dead link, timeout) is skipped and
counted rather than aborting the whole ZIP -- the UI shows how many were
left out, same pattern as the existing watermark-exclusion note.

## Watermarking (optional)
The admin area's "Wasserzeichen" tab configures one watermark globally —
either an uploaded image (ideally a transparent PNG logo/signature) or a
line of text — plus a position (3x3 grid: corners/edges/center), a size
and a transparency/opacity level (10-100%). It's a **CSS overlay**
(`src/components/WatermarkOverlay.tsx`), not baked into the file: nothing
on the server touches the image bytes, so there's no image processing
dependency and no cache to manage.

Size is expressed as a percentage of *each individual photo's own
rendered width* (`watermark_size`, e.g. 15 = the watermark's height is
15% of that photo's width) using CSS container query units (`cqw`/`cqh`,
`container-type: size` on the overlay div) rather than a couple of fixed
viewport-breakpoint sizes — the earlier fixed-size approach looked
inconsistent across a masonry grid of differently sized/cropped photos
(especially Drive-sourced ones with varying resolutions). Width, not
height, is the sizing basis: the gallery/portfolio grids (`GalleryView.tsx`,
`PortfolioSection.tsx`) render photos at a fixed column width with height
following each photo's own aspect ratio, so an earlier height-based version
of this made landscape photos (shorter rendered height) show a visibly
smaller watermark than portrait ones at the very same column width — width
is the dimension that's actually consistent across differently-oriented
photos there. The other axis is only used as a safety cap (`min(Xcqw,
60cqh)` for an image watermark, `min(Xcqw, 45cqh)` for text) so an extreme
short/wide panorama can't let the watermark overflow its own height.

Watermarking is **per-photo**, both in galleries (`gallery_photos.watermark_enabled`)
and in the portfolio (`portfolio_images.watermark_enabled`) — there's no
gallery-wide or collection-wide flag. Each is toggled individually (a small
stamp-icon button per photo in `AdminPhotos.tsx`/`AdminPortfolio.tsx`),
plus "Alle"/"Keine" buttons in both admin lists to set it on every
item at once (`PUT .../watermark-all` endpoints in
`server/routes/galleries.js` and `server/routes/portfolio.js`).

- Because the overlay doesn't touch the file, the un-marked original is
  still reachable at its real URL — so wherever a photo is watermarked,
  downloading is also blocked *for that photo*: it's excluded from the
  "Alle herunterladen"/"Auswahl herunterladen" bulk download (with a note
  saying how many were skipped), its single-photo lightbox download button
  is hidden
  (`GalleryView.tsx`), a favorited watermarked photo is skipped in the
  favorites bulk download (`FavoritesView.tsx`, `favorites.ts`'s
  `watermarked` flag), and right-click/drag-out is disabled on the
  `<img>` itself. This is a basic deterrent for casual downloading, not
  real DRM — the raw URL is still technically reachable (e.g. via browser
  dev tools), same as any web watermark; there's an (i) tooltip next to
  the "Wasserzeichen" admin heading explaining this.
- Only applies to photos — videos are left alone entirely (no overlay, no
  download blocking), since it wouldn't protect anything meaningful there.

## Homepage
The default landing page (`#home`, also reached by clicking the logo in the
header) is a single-page "link in bio"-style page (`HomeSection` in
`Portal.tsx`) — logo, business name, `site_settings.home_name` (person's
name) and `home_location`, then a single "Kontakt" link card (only
rendered if at least one of email/phone/WhatsApp is configured) that
navigates to the Kontakt page rather than showing the contact details
inline, a free-text tagline (`home_tagline`, one line per newline), a link
card into the Portfolio (live item count + first image as thumbnail), a
link card into the Galerien overview right below it (live published-
gallery count, matching the same `published = 1 AND unlisted = 0` count
the `#galleries` page itself shows — deliberately a plain "G" badge
instead of a photo, since no single gallery cover should stand in for
the whole list), and an Instagram "Follow" card. No map. All of it is
editable in Admin →
Startseite → "Homepage"/"Kontakt-Seite" — Instagram/email/phone/WhatsApp
come from the same `about_*` fields used by the Kontakt page, so they only
need to be set once. The Kontakt page itself (`AboutSection`) still shows
each contact method as its own card, including the actual details — its
WhatsApp card displays the `wa.me/...` link text rather than the raw phone
number, since that's what the card's href (`whatsAppLink()`) actually
points at.

## Favicon and browser tab title
Both the tab icon and tab title are editable in Admin → Startseite →
"Browser-Tab", applied at runtime in `App.tsx` on load — the app is an
SPA with one static `index.html`, so changing either takes effect without
a rebuild:
- The icon comes from `site_settings.favicon_url` (`src/lib/favicon.ts`),
  uploadable via the same `/api/admin/uploads` endpoint used for cover
  images. Seeded by default with the shipped
  `public/assets/images/favicon-kp.png` (the "k/p" logo); `index.html`
  also points its static `<link rel="icon">` there directly, so it's
  already correct on the very first paint, before the JS above can run.
- The title comes from `site_settings.site_title` (applied via
  `document.title =`), defaulting to `KRAUSE Gallery — krause.productions`
  (also `index.html`'s static `<title>`, for the same first-paint reason).

## Site logo
The logo shown top-left in the public header, in the footer, on the
homepage, and in the admin header/login screen (`site_settings.logo_url`)
is editable in Admin → Startseite → "Branding", uploaded the same way as
the favicon. Seeded by default with the shipped krause.productions logo
file, so nothing changes visually until an admin uploads their own. It's
always rendered with a `brightness-0 invert` CSS filter (turns it into a
plain white silhouette) to match the site's dark theme consistently across
every usage — a non-transparent or colored logo will lose its own colors
because of this, which the admin UI's help text calls out.

## Impressum
A free-text Impressum page (`site_settings.impressum_text`, edited as a
plain textarea in Admin → Startseite → "Impressum") is publicly reachable
at `#impressum` and linked from the footer. Pre-filled once (on first
migration/boot, only while the field is still empty — `server/db.js`)
with a placeholder §5 TMG / §18 MStV template, its fill-in fields in
CAPS (`VOR- UND NACHNAME`, `STRASSE UND HAUSNUMMER`, ...) so they're easy
to find and replace with real data — never invented/guessed, since it's
legal content the site owner has to supply themselves.

## Datenschutzerklärung
A free-text privacy policy page (`site_settings.datenschutz_text`, edited
as a plain textarea in Admin → Startseite → "Datenschutzerklärung") is
publicly reachable at `#datenschutz` and linked from the footer, same
pattern as the Impressum. Pre-filled once (on first migration/boot, only
while the field is still empty — `server/db.js`) with a full drafted
notice reflecting this app's actual data processing (no analytics, no
contact form, the one admin-only auth cookie, favorites in localStorage,
Drive as a backend-only tool with no visitor data exposure, and the
site owner's real contact/hosting details) rather than a generic
boilerplate — worth a lawyer's review before relying on it, especially the
section on photos of identifiable people at events.

## Activity feed
Admin → "Aktivität" (`AdminActivity.tsx`) shows a notification-center-style
feed of two event types, newest first: which file was last downloaded
(single-photo download in the lightbox, a gallery ZIP, or the favorites
bulk download — all client-side actions, since there's no server-side
download endpoint to hook into otherwise) and when someone unlocked a
password-protected gallery with the *correct* password (a wrong attempt is
never logged). Backed by `activity_log` (`server/lib/activity.js`'s
`logActivity()`, `server/routes/activity.js`) — deliberately stores no
visitor-identifying data at all: no IP address, no user agent, no cookies
or session id, just the event type, which gallery, a short detail string
(e.g. a filename or "ZIP – 12 Datei(en)"), and a timestamp. Because no
personal data is captured, this doesn't need a Datenschutzerklärung
disclosure. `logActivity()` trims the table to the most recent 500 rows on
every insert, so it's bounded without needing a retention job; the admin
can also clear it entirely with the tab's "Leeren" button
(`DELETE /admin/activity`).

The download-side logging is inherently "trust the client" (any visitor's
browser could POST a fake entry to `/api/activity/downloads`) since the
files themselves are served as plain public static files with no
per-request server hook to distinguish a deliberate download click from
normal page rendering — an acceptable tradeoff for an owner-facing
activity feed, not a security boundary. The endpoint does at least check
that a given `gallery_id` refers to a real, published gallery before
logging, to keep out obviously garbage entries. The gallery-unlock side is
fully server-authoritative instead: it's logged directly inside the
existing `POST /galleries/:id/unlock` route, only in the branch where
`bcrypt.compareSync` actually succeeds.

Downloads never log while the request carries a valid admin session cookie
(`isAdminRequest(req)` in `server/auth.js`, checked in
`POST /activity/downloads`) — the feed is meant to show what *other* people
are doing, so the admin browsing/downloading from the public site in the
same browser they're logged into the admin panel with (that cookie is sent
on every same-origin request, public pages included) doesn't show up as if
a visitor did it. A genuine visitor, with no admin cookie at all, is logged
normally.

The gallery-unlock side is *not* gated on the admin cookie the same way,
only on which password unlocked it: unlocking with the gallery's own real
share password is always logged, even if the admin happens to be logged in
at the time (e.g. testing that a password they just set actually works) —
only unlocking via the admin-master-password shortcut (above, "Gallery
visibility") is excluded, since that one specifically can never represent
a real visitor's experience.

## Security: brute-force protection and headers
Both password checks are throttled per client IP (`server/lib/rateLimit.js`,
in-memory, reset on restart): the admin login (10 failures / 15 min) and a
gallery's password unlock (20 failures / 15 min, shared across all galleries,
since the admin password works there as a master key and the unlock form
would otherwise have been an unthrottled way to guess it). Only failed
attempts count; while blocked, even the correct password gets a 429 with
`Retry-After`, and a success clears the counter. Needs the real client IP,
so `server/app.js` sets Express's `trust proxy` — by default trusting only
private/local hops (Docker, same host, Tailscale `100.64.0.0/10`) so a
visitor can't spoof `X-Forwarded-For`; override with `TRUST_PROXY` (`true`,
a hop count, or an IP/CIDR list) if the reverse proxy reaches the app from
a public IP. Every response also gets `X-Content-Type-Options`,
`X-Frame-Options: SAMEORIGIN`, `Referrer-Policy` and `Permissions-Policy`.
No CSP on purpose — the admin's Google Picker loads scripts/iframes from
several Google origins.

## Protecting watermarked photos from "save image"
Watermarked photos (grid, lightbox, portfolio, favorites) render through
`ProtectedImage` (`src/components/ProtectedImage.tsx`): the `<img>` gets
`pointer-events: none` + `-webkit-touch-callout: none` (`.protected-img` in
`index.css`) and a transparent shield `<div>` sits on top, so a mobile
long-press or a desktop right-click lands on a plain div with no image to
offer a save menu for. A plain `onContextMenu` preventDefault (the earlier
approach) never covered iOS Safari's long-press "Bild sichern" menu, which
ignores it. Clicks still work through the shield's own `onClick` (opens the
lightbox). Non-watermarked photos are deliberately left alone — they have a
download button anyway. Still only a deterrent, like the watermark itself.

## Link previews and SEO
Gallery share links are `/g/<token>` (both the plain link and the
Cloudflare permalink Worker, which now redirects there instead of to
`/#gallery/<token>`). The server renders `index.html` for that path with the
gallery's own title, date/venue/description and cover as Open Graph/Twitter
tags (`server/lib/pageMeta.js`) — that's what WhatsApp, iMessage, Instagram
DMs etc. show as the preview card, since those crawlers never run JS and the
part after `#` never reaches the server. `src/main.tsx` then rewrites the URL
to `/#gallery/<token>` client-side (`history.replaceState`, no reload).
Old `/#gallery/<token>` links keep working. `/g/` pages carry `noindex`
(meta + `X-Robots-Tag`) so private client galleries stay out of search
engines; every other page gets site-wide tags (site title, homepage
tagline, logo). `index.html` is therefore never served as a raw static file
(`express.static(..., { index: false })`). `public/robots.txt` only blocks
`/api/admin/` — `/g/` must stay crawlable for the preview cards.

## Gallery expiry ("Verfügbar bis")
Optional per gallery (`galleries.expires_at`, `YYYY-MM-DD`, inclusive, in
`SITE_TIMEZONE`, default `Europe/Berlin`), set in the gallery dialog. Past
it, the gallery disappears from every public endpoint (`410 expired`,
`publicUnavailableReason()` in `server/routes/galleries.js`) and the share
link shows "Galerie abgelaufen" — but nothing is deleted; extending or
clearing the date brings it straight back. The admin list shows a
"bis …"/"Abgelaufen" badge.

## Folders inside a gallery ("Ordner", optional)
A gallery can optionally be split into named folders (e.g. "Trauung",
"Feier", "Videos") — `gallery_sections` (id, gallery_id, name, sort_order)
plus a nullable `gallery_photos.section_id`. Without any folder, nothing
changes: one flat grid, exactly as before. With folders, the public
gallery (`GalleryView.tsx`) opens on a folder overview (`FolderOverview`):
one card per non-empty folder (first photo as thumbnail, watermarked if
that photo is, plus photo/video counts) and a "Weitere" card for photos in
no folder, if any. The visitor picks a folder first; "Alle N Dateien auf
einmal anzeigen" below the cards still shows everything at once. This
replaced a tab bar that defaulted to "Alle", which showed e.g. a folder of
watermarked copies and one of the clean originals mixed together, every
photo twice. Inside a folder, "← Alle Ordner" goes back to the overview;
the grid, the lightbox's prev/next, and "Alle herunterladen" (relabelled
"Ordner herunterladen", ZIP named `<gallery>-<folder>`) all follow the
open folder. Empty folders are never shown to visitors, and with only one
thing to choose (a single folder, no loose photos) the overview is
skipped and the gallery shows as one grid.

Managed in the gallery's "Fotos" dialog (`AdminPhotos.tsx`), which is
built around drag & drop. A folder bar is pinned in the dialog's sticky
header: "Alle" · each folder (with count) · "Ohne Ordner" · "+ Neuer
Ordner". Every chip in it is a drop target, so it stays reachable while
scrolling a long grid:
- drag a photo tile onto a folder to move it there. If the tile is part
  of the current selection, the whole selection moves (custom
  "N Dateien" drag image). Dropping on "Ohne Ordner" takes photos out of
  every folder, and dropping on "+ Neuer Ordner" asks for a name, creates
  the folder and moves the photos into it in one go;
- drag files from the PC onto a folder chip to upload straight into it,
  or onto the upload zone/grid to upload into the folder that is open
  (non-image/video files are skipped);
- drag a folder chip onto another one to reorder folders.
Clicking a chip opens that folder: the grid shows only its contents, and
everything added from then on lands in it. That covers PC upload (sent as
a `section_id` form field), Drive picks, links and newly linked Drive
folders. This replaced a separate "Neue Fotos landen in" dropdown and the
per-row folder dropdowns.

The open folder's actions sit under the bar: rename (or double-click the
chip), move left/right, delete. Deleting a folder **never deletes
photos**; they fall back to "Ohne Ordner"
(`DELETE /admin/galleries/:id/sections/:sectionId`).

Photos show as a thumbnail grid:
- click a tile to select it, shift+click to select a range;
- drag a tile before or after another to reorder (an amber insertion bar
  shows where it lands; a selected block moves together);
- the ‹ › arrows under each tile are the touch fallback;
- on devices without drag & drop, select tiles and use "In Ordner
  verschieben …" in the toolbar (also offers "+ Neuer Ordner …").

Moves are optimistic and saved through
`PUT /admin/galleries/:id/photos/section`, which is registered before
`/photos/:photoId`. The Google Drive / link sources sit in a collapsible
"Google Drive & Link" panel under the upload zone. The dialog swallows
stray file drops so a missed drop never makes the browser navigate to the
file. A linked Drive folder has its own target folder
(`gallery_drive_folders.section_id`, used by `syncDriveFolder()` for new
files); changing it (`PUT .../drive-folders/:folderRefId`) also moves the
photos it already mirrored in. Every `section_id` from a request is
validated to belong to the same gallery (`resolveSectionId()` in
`server/routes/galleries.js`).

Public access mirrors the photos themselves: `GET /galleries/:id/sections`
for an unprotected gallery (401 for a protected one, 410 when expired),
and a protected gallery's folders come only with a successful
`POST /galleries/:id/unlock` response (`{ photos, sections }`).

## Video controls
The native `<video controls>` bar (play/pause, seek, volume, fullscreen)
must stay clickable: in the grid, the hover title overlay is hidden for
videos and every overlay there is `pointer-events-none`; the hover-scale
effect is left off videos (it pushed the control bar out of the
`overflow-hidden` card); the lightbox stacks media, title and the
favorite/download buttons in normal flow (they used to be absolutely
positioned on top of the video's control bar). Arrow keys on a focused
video seek within it instead of switching photos. Same no-scale fix in
`PortfolioSection.tsx`.

## Video loading speed
A grid/portfolio video **with a poster** uses `preload="none"`, so opening a
page no longer pulls a chunk of every video up front — it loads only when
played (`videoProps()` in `PortfolioSection.tsx`, `videoSourceProps()` in
`GalleryView.tsx`). Without a poster, `preload="metadata"` + `#t=0.5`
shows an early frame. The lightbox, opened on purpose, uses
`preload="auto"`. `/uploads` and `/media` are served with
`Cache-Control: max-age=30d, immutable` (UUID file names never change
content), so repeat visits load from the browser cache. Not fixable
server-side without ffmpeg: very high bitrates (4K camera originals) and
MP4s without "fast start" — export web versions for the portfolio.

## Photo order: drag & drop, capture time
`AdminPhotos.tsx` tiles are draggable (HTML5 drag & drop, desktop; the
‹ › arrows remain for touch) and every reorder is saved in one request
(`PUT /admin/galleries/:id/photos/order` with the full id list) instead of
one update per swapped pair. "Nach Aufnahmezeit sortieren"
(`POST .../photos/sort-by-capture-time`, `server/lib/captureTime.js`) reads
EXIF `DateTimeOriginal` from PC-uploaded JPEGs (small hand-rolled reader, no
dependency) or Drive's `imageMediaMetadata.time` (else `createdTime`),
caches it in `gallery_photos.taken_at`, and rewrites `sort_order`; photos
without a capture time keep their relative order at the end.

## Video posters
The server has no ffmpeg (same no-native-tooling constraint as `jimp`), so
video stills are grabbed in the admin's own browser
(`src/lib/videoPoster.ts`, `<video>` + `<canvas>`, ~1 s in): automatically
for every video in a PC upload (sent alongside as `posters` files named
`poster-<i>.jpg`, `i` = the video's index in `files`, used as its
`preview_url`), and on demand for older/Drive/URL videos via "Video-
Vorschaubilder erzeugen" (`POST .../photos/:photoId/poster`). A video still
without a poster (`preview_url` == its own file) is rendered without a
`poster` attribute and with a `#t=0.5` media fragment, so browsers show an
early frame instead of a black box.

### Choosing a video's title image
"Titelbild festlegen" on a video (tile action in `AdminPhotos.tsx`, row
action in `AdminPortfolio.tsx`) opens `VideoPosterDialog.tsx`: the video
with native controls plus a scrub slider and ±1 frame / ±1 s steps; "Dieses
Bild verwenden" grabs the current frame on a `<canvas>` (max 1920 px wide),
"Bild hochladen" takes an image instead — both then go through
`CoverCropEditor` in the **video's own aspect ratio** (landscape output up
to 1920 px wide). "Titelbild entfernen" drops the own poster again (gallery:
`DELETE .../photos/:photoId/poster`; portfolio: `image_url = video_url`), so
an early frame of the video shows instead. Gallery posters are stored via
`POST .../photos/:photoId/poster`, portfolio posters via
`/admin/portfolio/upload` + `image_url`. WebM recordings without a duration
in their header are handled by seeking far past the end once so the browser
computes it (`durationchange`). External video URLs load through
`toFetchable()` so the canvas isn't tainted; if a frame still can't be read
the dialog says so and points to "Bild hochladen".

## Audio / MP3
MP3s (and m4a/aac/wav/ogg) can be added everywhere photos and videos can:
gallery PC upload (`media-upload`), gallery link ("Audio" type), linked
Drive folders (`driveSync.js` includes `audio/*`), and the portfolio (PC
upload via `POST /admin/portfolio/upload`, or link). The server accepts an
audio file by mime type *or* extension (`isAudioUpload()`), since browsers
often send m4a etc. without a usable type. No transcoding or preview job.

Data model: `media_type = 'audio'`. In a gallery, `original_url` and
`video_url` hold the audio file; `preview_url` is the cover. In the
portfolio, `video_url` is the audio and `image_url` the cover. "No own
cover" is encoded as the cover URL **equal to the audio URL**
(`ownCoverUrl()` in `src/lib/media.ts`); the site then renders a generated
"MP3 display" instead (`AudioCover` in `src/components/AudioCover.tsx`:
gradient from the shared `paletteFor()`, note icon, deterministic
waveform, title). `AudioTile` = square artwork + native `<audio controls>`.

Covers: "Cover festlegen" on an audio entry (admin gallery photos and
admin portfolio) opens `AudioCoverDialog.tsx`: upload an image and crop it
in the same `CoverCropEditor` as gallery covers, but **square**
(`aspect={1}`); re-crop the current cover; or "MP3-Anzeige verwenden" to
go back to the generated display. Galleries store the cover via the
existing video-poster endpoint and revert with
`DELETE /admin/galleries/:id/photos/:photoId/poster` (resets `preview_url`
to the media URL, deletes the old poster file); the portfolio uploads the
cropped JPEG via `/admin/portfolio/upload` and sets `image_url`.

Audio is never watermarked or download-blocked. A gallery's
`first_photo_url` (cover fallback) skips audio/video entries without a
real image. Publicly, audio counts as "N Audio" in the folder overview;
the lightbox shows the artwork with an autoplaying player; the portfolio
titles audio with the caption's first line (never the file name).

## Notes
- The app uses hash-based routing (`#admin`, `#portfolio`, `#galleries`, `#about`).
- Backend routes live in `server/routes/`; the frontend talks to them through
  `src/lib/api.ts` (no direct DB access from the browser).
- The admin header (`Admin.tsx`) hides its "Admin / KRAUSE Gallery" text
  label and the "Portal ansehen"/"Abmelden" button labels below the `sm`
  breakpoint (icon-only), and the tab bar below it (`Galerien` /
  `Portfolio` / `Google Drive` / `Startseite` / `Wasserzeichen`) scrolls
  horizontally instead of wrapping/squeezing tab labels
  (`overflow-x-auto` + `whitespace-nowrap flex-shrink-0` on each tab) —
  fixing a mobile layout where the header text wrapped into the fixed
  header's height and visually collided with the buttons next to it, and
  the two rightmost tabs were pushed out of the header's actual footprint.
  The public site header (`Portal.tsx`) already hid its own text label the
  same way; its mobile dropdown menu panel needs its own explicit opaque
  background (`bg-[#0a0a0a]`, not inherited from the translucent/blurred
  top bar) — the backdrop-blur/opacity classes live on an inner wrapper
  around just the top bar row now, not on `<header>` itself, so the
  dropdown (a sibling, not a descendant of that blurred wrapper) never
  picks it up.
