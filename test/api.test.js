// API tests (Node's built-in test runner, no extra dependencies):
//   npm test
// Each run uses a throwaway data directory, so it never touches data/.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'krause-gallery-test-'));
process.env.DATA_DIR = dataDir;
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_PASSWORD = 'test-admin-pw';
process.env.SESSION_SECRET = 'test-secret';
process.env.TRUST_PROXY = 'true'; // lets tests pose as different IPs via X-Forwarded-For

const { app } = await import('../server/app.js');
const { loginLimiter, unlockLimiter } = await import('../server/lib/rateLimit.js');
const { readExifDate } = await import('../server/lib/captureTime.js');

let server;
let base;
let cookie = '';
let ipCounter = 0;
const freshIp = () => `203.0.113.${++ipCounter}`;

async function api(method, url, { body, admin = false, ip = '198.51.100.1', raw = false } = {}) {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': ip,
      ...(admin ? { cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (raw) return res;
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, json, text, headers: res.headers };
}

async function createGallery(overrides = {}) {
  const res = await api('POST', '/api/admin/galleries', {
    admin: true,
    body: { name: 'Testgalerie', date: '2026-09-06', venue: 'Kassel', published: true, ...overrides },
  });
  assert.equal(res.status, 201);
  return res.json;
}

async function addPhoto(galleryId, title) {
  const res = await api('POST', `/api/admin/galleries/${galleryId}/photos`, {
    admin: true,
    body: { title, preview_url: `https://example.com/${title}.jpg`, original_url: `https://example.com/${title}.jpg` },
  });
  assert.equal(res.status, 201);
  return res.json;
}

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const res = await api('POST', '/api/admin/login', {
    raw: true,
    body: { username: 'admin', password: 'test-admin-pw' },
  });
  assert.equal(res.status, 200);
  cookie = res.headers.get('set-cookie').split(';')[0];
});

after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('security headers are set', async () => {
  const res = await api('GET', '/api/settings');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.ok(res.headers.get('referrer-policy'));
});

test('admin routes require login', async () => {
  const res = await api('GET', '/api/admin/galleries');
  assert.equal(res.status, 401);
});

test('login is throttled after 10 failures per IP, other IPs unaffected', async () => {
  loginLimiter.reset();
  const ip = freshIp();
  for (let i = 0; i < 10; i++) {
    const res = await api('POST', '/api/admin/login', { ip, body: { username: 'admin', password: 'wrong' } });
    assert.equal(res.status, 401);
  }
  const blocked = await api('POST', '/api/admin/login', { ip, body: { username: 'admin', password: 'test-admin-pw' } });
  assert.equal(blocked.status, 429, 'even the right password is refused while blocked');
  assert.ok(blocked.headers.get('retry-after'));
  const other = await api('POST', '/api/admin/login', { ip: freshIp(), body: { username: 'admin', password: 'test-admin-pw' } });
  assert.equal(other.status, 200);
});

test('gallery password unlock: wrong/right/master password and throttling', async () => {
  unlockLimiter.reset();
  const gallery = await createGallery({ name: 'Geschützt' });
  await api('PUT', `/api/admin/galleries/${gallery.id}/password`, { admin: true, body: { password: 'kunde123' } });

  assert.equal((await api('GET', `/api/galleries/${gallery.id}/photos`)).status, 401);
  const ip = freshIp();
  assert.equal((await api('POST', `/api/galleries/${gallery.id}/unlock`, { ip, body: { password: 'nope' } })).status, 401);
  assert.equal((await api('POST', `/api/galleries/${gallery.id}/unlock`, { ip, body: { password: 'kunde123' } })).status, 200);
  assert.equal(
    (await api('POST', `/api/galleries/${gallery.id}/unlock`, { ip, body: { password: 'test-admin-pw' } })).status,
    200,
    'admin password works as master key',
  );

  const attacker = freshIp();
  for (let i = 0; i < 20; i++) {
    await api('POST', `/api/galleries/${gallery.id}/unlock`, { ip: attacker, body: { password: `guess${i}` } });
  }
  const blocked = await api('POST', `/api/galleries/${gallery.id}/unlock`, { ip: attacker, body: { password: 'kunde123' } });
  assert.equal(blocked.status, 429);
});

test('no password ever reaches a visitor (only the logged-in admin)', async () => {
  unlockLimiter.reset();
  const listed = await createGallery({ name: 'Leak-Check' });
  const unlisted = await createGallery({ name: 'Leak-Check privat', unlisted: true });
  const pages = [];
  for (const gallery of [listed, unlisted]) {
    await api('PUT', `/api/admin/galleries/${gallery.id}/password`, { admin: true, body: { password: 'GEHEIM-abc123' } });
    const { token } = (await api('POST', `/api/admin/galleries/${gallery.id}/link`, { admin: true })).json;
    pages.push(
      `/api/gallery-links/${token}`,
      `/g/${token}`,
      `/api/galleries/${gallery.id}/photos`,
    );
    const ip = freshIp();
    for (const password of ['falsch', 'GEHEIM-abc123', 'test-admin-pw']) {
      const res = await api('POST', `/api/galleries/${gallery.id}/unlock`, { ip, body: { password } });
      assert.ok(!res.text.includes('GEHEIM-abc123') && !res.text.includes('test-admin-pw'), `unlock response (${password})`);
    }
  }
  pages.push('/', '/api/galleries', '/api/site-settings', '/api/portfolio', '/robots.txt');
  for (const url of pages) {
    const res = await api('GET', url);
    assert.ok(!res.text.includes('GEHEIM-abc123'), `share password leaked on ${url}`);
    assert.ok(!res.text.includes('test-admin-pw'), `admin password leaked on ${url}`);
    for (const g of [res.json].flat().filter((x) => x && typeof x === 'object' && 'password' in x)) {
      assert.equal(g.password, null, `password field not null on ${url}`);
    }
  }
  const admin = await api('GET', '/api/admin/galleries', { admin: true });
  assert.ok(admin.text.includes('GEHEIM-abc123'), 'the logged-in admin can still look it up');
});

test('drafts and unlisted galleries stay out of the public overview', async () => {
  const draft = await createGallery({ name: 'Entwurf', published: false });
  const unlisted = await createGallery({ name: 'Privat', unlisted: true });
  const ids = (await api('GET', '/api/galleries')).json.map((g) => g.id);
  assert.ok(!ids.includes(draft.id));
  assert.ok(!ids.includes(unlisted.id));
  assert.equal((await api('GET', `/api/galleries/${draft.id}/photos`)).status, 404);
  assert.equal((await api('GET', `/api/galleries/${unlisted.id}/photos`)).status, 200);
});

test('expired galleries are gone publicly (410) but kept in the admin', async () => {
  const gallery = await createGallery({ name: 'Abgelaufen', expires_at: '2020-01-01' });
  const { token } = (await api('POST', `/api/admin/galleries/${gallery.id}/link`, { admin: true })).json;

  assert.equal((await api('GET', `/api/gallery-links/${token}`)).status, 410);
  assert.equal((await api('GET', `/api/galleries/${gallery.id}/photos`)).status, 410);
  assert.ok(!(await api('GET', '/api/galleries')).json.some((g) => g.id === gallery.id));
  assert.ok((await api('GET', '/api/admin/galleries', { admin: true })).json.some((g) => g.id === gallery.id));

  const future = await api('PUT', `/api/admin/galleries/${gallery.id}`, { admin: true, body: { expires_at: '2999-12-31' } });
  assert.equal(future.json.expires_at, '2999-12-31');
  assert.equal((await api('GET', `/api/gallery-links/${token}`)).status, 200);

  assert.equal(
    (await api('PUT', `/api/admin/galleries/${gallery.id}`, { admin: true, body: { expires_at: 'morgen' } })).status,
    400,
  );
  const cleared = await api('PUT', `/api/admin/galleries/${gallery.id}`, { admin: true, body: { expires_at: null } });
  assert.equal(cleared.json.expires_at, null);
});

test('bulk reorder puts photos in the given order', async () => {
  const gallery = await createGallery({ name: 'Sortierung' });
  const a = await addPhoto(gallery.id, 'a');
  const b = await addPhoto(gallery.id, 'b');
  const c = await addPhoto(gallery.id, 'c');
  const res = await api('PUT', `/api/admin/galleries/${gallery.id}/photos/order`, {
    admin: true,
    body: { photoIds: [c.id, a.id, 'not-in-this-gallery'] },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.json.photos.map((p) => p.title),
    ['c', 'a', 'b'],
    'unknown ids ignored, unlisted photos keep their order at the end',
  );
});

test('EXIF capture time is read from a JPEG', () => {
  // Minimal JPEG: SOI + APP1(Exif, little-endian TIFF, IFD0 -> ExifIFD with DateTimeOriginal).
  const date = Buffer.from('2026:09:06 21:14:03\0', 'latin1'); // 20 bytes
  const tiff = Buffer.alloc(8 + 18 + 18 + date.length);
  tiff.write('II', 0, 'latin1');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4); // IFD0 at 8
  tiff.writeUInt16LE(1, 8); // 1 entry
  tiff.writeUInt16LE(0x8769, 10); // ExifIFD pointer
  tiff.writeUInt16LE(4, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt32LE(26, 18); // Exif IFD at 26
  tiff.writeUInt32LE(0, 22);
  tiff.writeUInt16LE(1, 26);
  tiff.writeUInt16LE(0x9003, 28); // DateTimeOriginal
  tiff.writeUInt16LE(2, 30); // ASCII
  tiff.writeUInt32LE(date.length, 32);
  tiff.writeUInt32LE(44, 36); // value offset
  tiff.writeUInt32LE(0, 40);
  date.copy(tiff, 44);
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const header = Buffer.from([0xff, 0xe1, 0, 0]);
  header.writeUInt16BE(app1.length + 2, 2);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), header, app1, Buffer.from([0xff, 0xd9])]);

  assert.equal(readExifDate(jpeg), '2026-09-06T21:14:03');
  assert.equal(readExifDate(Buffer.from('not a jpeg')), null);
});

test('optional folders: create, assign, move, public listing, delete keeps photos', async () => {
  const gallery = await createGallery({ name: 'Ordner' });
  const other = await createGallery({ name: 'Andere' });
  const a = await addPhoto(gallery.id, 'a');
  const b = await addPhoto(gallery.id, 'b');

  // No folders yet: public listing is just empty.
  let pub = await api('GET', `/api/galleries/${gallery.id}/sections`);
  assert.equal(pub.status, 200);
  assert.deepEqual(pub.json, []);

  const s1 = (await api('POST', `/api/admin/galleries/${gallery.id}/sections`, { admin: true, body: { name: 'Trauung' } })).json;
  const s2 = (await api('POST', `/api/admin/galleries/${gallery.id}/sections`, { admin: true, body: { name: 'Feier' } })).json;
  assert.equal((await api('POST', `/api/admin/galleries/${gallery.id}/sections`, { admin: true, body: { name: '  ' } })).status, 400);
  const foreign = (await api('POST', `/api/admin/galleries/${other.id}/sections`, { admin: true, body: { name: 'Fremd' } })).json;

  // New photo straight into a folder; a folder of another gallery is refused.
  const c = (
    await api('POST', `/api/admin/galleries/${gallery.id}/photos`, {
      admin: true,
      body: { title: 'c', preview_url: 'https://example.com/c.jpg', original_url: 'https://example.com/c.jpg', section_id: s2.id },
    })
  ).json;
  assert.equal(c.section_id, s2.id);
  const refused = await api('PUT', `/api/admin/galleries/${gallery.id}/photos/${a.id}`, {
    admin: true,
    body: { section_id: foreign.id },
  });
  assert.equal(refused.status, 400);

  // Bulk move, single update, and an update that doesn't mention section_id keeps it.
  const moved = await api('PUT', `/api/admin/galleries/${gallery.id}/photos/section`, {
    admin: true,
    body: { photoIds: [a.id, b.id], section_id: s1.id },
  });
  assert.equal(moved.status, 200);
  assert.equal(moved.json.updated, 2);
  await api('PUT', `/api/admin/galleries/${gallery.id}/photos/${b.id}`, { admin: true, body: { title: 'b2' } });
  let photos = (await api('GET', `/api/galleries/${gallery.id}/photos`)).json;
  assert.deepEqual(
    photos.map((p) => [p.title, p.section_id]),
    [['a', s1.id], ['b2', s1.id], ['c', s2.id]],
  );

  // Reorder + rename, visible publicly.
  await api('PUT', `/api/admin/galleries/${gallery.id}/sections/order`, { admin: true, body: { sectionIds: [s2.id, s1.id] } });
  await api('PUT', `/api/admin/galleries/${gallery.id}/sections/${s1.id}`, { admin: true, body: { name: 'Kirche' } });
  pub = await api('GET', `/api/galleries/${gallery.id}/sections`);
  assert.deepEqual(pub.json.map((s) => s.name), ['Feier', 'Kirche']);

  // Deleting a folder never deletes its photos.
  assert.equal((await api('DELETE', `/api/admin/galleries/${gallery.id}/sections/${s1.id}`, { admin: true })).status, 200);
  photos = (await api('GET', `/api/galleries/${gallery.id}/photos`)).json;
  assert.equal(photos.length, 3);
  assert.deepEqual(photos.map((p) => p.section_id), [null, null, s2.id]);
});

test('folders of a protected gallery only come with a successful unlock', async () => {
  const gallery = await createGallery({ name: 'Geschützte Ordner' });
  await api('PUT', `/api/admin/galleries/${gallery.id}/password`, { admin: true, body: { password: 'geheim' } });
  await api('POST', `/api/admin/galleries/${gallery.id}/sections`, { admin: true, body: { name: 'Privat' } });
  assert.equal((await api('GET', `/api/galleries/${gallery.id}/sections`)).status, 401);
  const unlocked = await api('POST', `/api/galleries/${gallery.id}/unlock`, { ip: freshIp(), body: { password: 'geheim' } });
  assert.equal(unlocked.status, 200);
  assert.deepEqual(unlocked.json.sections.map((s) => s.name), ['Privat']);
});

test('gallery order: new ones go first, manual order applies to admin and public lists', async () => {
  const before = (await api('GET', '/api/admin/galleries', { admin: true })).json.map((g) => g.id);
  const x = await createGallery({ name: 'Order X' });
  const y = await createGallery({ name: 'Order Y' });
  let admin = (await api('GET', '/api/admin/galleries', { admin: true })).json.map((g) => g.id);
  assert.deepEqual(admin.slice(0, 2), [y.id, x.id], 'newest gallery is at the front');

  const res = await api('PUT', '/api/admin/galleries/order', { admin: true, body: { galleryIds: [x.id, 'unknown', y.id] } });
  assert.equal(res.status, 200);
  admin = res.json.map((g) => g.id);
  assert.deepEqual(admin, [x.id, y.id, ...before], 'given ids first, the rest keep their order');

  const pub = (await api('GET', '/api/galleries')).json.map((g) => g.id);
  assert.ok(pub.indexOf(x.id) < pub.indexOf(y.id), 'public overview follows the manual order');
  assert.equal((await api('PUT', '/api/admin/galleries/order', { body: { galleryIds: [x.id] } })).status, 401);
});

test('cover crop: source + settings are stored, kept and cleared with the cover', async () => {
  const crop = { cx: 0.4, cy: 0.6, zoom: 1.5, rotation: 1, flipX: true, brightness: 1.1, contrast: 1, saturation: 0.9, evil: 'x' };
  const gallery = await createGallery({ name: 'Cover', cover_url: '/uploads/crop.jpg', cover_source_url: '/uploads/orig.jpg', cover_crop: crop });
  assert.equal(gallery.cover_source_url, '/uploads/orig.jpg');
  const { evil, ...clean } = crop;
  assert.equal(evil, 'x');
  assert.deepEqual(gallery.cover_crop, clean, 'unknown keys are dropped');

  // Unrelated edit keeps the crop info.
  let res = await api('PUT', `/api/admin/galleries/${gallery.id}`, { admin: true, body: { name: 'Cover 2' } });
  assert.deepEqual(res.json.cover_crop, clean);
  assert.equal(res.json.cover_source_url, '/uploads/orig.jpg');

  // A new cover without crop info clears it.
  res = await api('PUT', `/api/admin/galleries/${gallery.id}`, { admin: true, body: { cover_url: 'https://example.com/a.jpg' } });
  assert.equal(res.json.cover_source_url, '');
  assert.equal(res.json.cover_crop, null);

  // Removing the cover clears it even if sent.
  res = await api('PUT', `/api/admin/galleries/${gallery.id}`, {
    admin: true,
    body: { cover_url: '', cover_source_url: '/uploads/orig.jpg', cover_crop: crop },
  });
  assert.equal(res.json.cover_source_url, '');
  assert.equal(res.json.cover_crop, null);
});

test('portfolio folders + captions: create, move, reorder, delete keeps images', async () => {
  const f1 = (await api('POST', '/api/admin/portfolio/folders', { admin: true, body: { name: 'Video' } })).json;
  const f2 = (await api('POST', '/api/admin/portfolio/folders', { admin: true, body: { name: 'Konzerte' } })).json;
  assert.equal((await api('POST', '/api/admin/portfolio/folders', { body: { name: 'x' } })).status, 401);

  const add = (body) => api('POST', '/api/admin/portfolio/images', { admin: true, body: { image_url: '/uploads/a.jpg', ...body } });
  const a = (await add({ title: 'IMG_1', caption: 'Anna · Kassel', folder_id: f2.id })).json;
  const b = (await add({ title: 'IMG_2' })).json;
  assert.equal(a.folder_id, f2.id);
  assert.equal(a.caption, 'Anna · Kassel');
  assert.equal(b.folder_id, null);
  assert.equal((await add({ folder_id: 'nope' })).status, 400);

  let res = await api('PUT', '/api/admin/portfolio/images/folder', { admin: true, body: { imageIds: [b.id], folder_id: f1.id } });
  assert.equal(res.json.images.find((i) => i.id === b.id).folder_id, f1.id);

  res = await api('PUT', `/api/admin/portfolio/images/${a.id}`, { admin: true, body: { caption: 'Ben' } });
  assert.equal(res.json.caption, 'Ben');
  assert.equal(res.json.folder_id, f2.id, 'unrelated update keeps the folder');

  res = await api('PUT', '/api/admin/portfolio/images/order', { admin: true, body: { imageIds: [b.id, a.id] } });
  const ids = res.json.images.map((i) => i.id);
  assert.ok(ids.indexOf(b.id) < ids.indexOf(a.id));

  res = await api('PUT', '/api/admin/portfolio/folders/order', { admin: true, body: { folderIds: [f2.id, f1.id] } });
  assert.deepEqual(res.json.map((f) => f.name).slice(0, 2), ['Konzerte', 'Video']);

  assert.equal((await api('DELETE', `/api/admin/portfolio/folders/${f1.id}`, { admin: true })).status, 200);
  const pub = (await api('GET', '/api/portfolio')).json;
  assert.ok(!pub.folders.some((f) => f.id === f1.id));
  assert.equal(pub.images.find((i) => i.id === b.id).folder_id, null, 'images survive a deleted folder');
});

test('audio upload: stored as audio, generated cover until a poster is set, removable again', async () => {
  const gallery = await createGallery({ name: 'Audio', auto_cover_banner: false });
  const upload = async (url, form) =>
    fetch(`${base}${url}`, { method: 'POST', headers: { cookie, 'x-forwarded-for': freshIp() }, body: form });

  const form = new FormData();
  form.append('files', new Blob([Buffer.from('ID3fake-mp3')], { type: 'audio/mpeg' }), 'Song.mp3');
  // Some browsers send no type at all -- recognised by the extension.
  form.append('files', new Blob([Buffer.from('fake-m4a')]), 'Interview.m4a');
  let res = await upload(`/api/admin/galleries/${gallery.id}/media-upload`, form);
  assert.equal(res.status, 201);
  const { photos } = await res.json();
  assert.deepEqual(photos.map((p) => p.media_type), ['audio', 'audio']);
  const song = photos[0];
  assert.equal(song.title, 'Song');
  assert.equal(song.preview_url, song.original_url, 'no own cover yet');
  assert.equal(song.video_url, song.original_url);

  // An audio entry without own cover is never used as the gallery cover fallback.
  let list = (await api('GET', '/api/admin/galleries', { admin: true })).json;
  assert.equal(list.find((g) => g.id === gallery.id).display_cover_url, '');

  const poster = new FormData();
  poster.append('poster', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'poster.jpg');
  res = await upload(`/api/admin/galleries/${gallery.id}/photos/${song.id}/poster`, poster);
  const withCover = await res.json();
  assert.notEqual(withCover.preview_url, song.original_url);
  list = (await api('GET', '/api/admin/galleries', { admin: true })).json;
  assert.equal(list.find((g) => g.id === gallery.id).display_cover_url, withCover.preview_url, 'a real cover can be the gallery cover');

  const removed = await api('DELETE', `/api/admin/galleries/${gallery.id}/photos/${song.id}/poster`, { admin: true });
  assert.equal(removed.json.preview_url, song.original_url);

  const bad = new FormData();
  bad.append('files', new Blob([Buffer.from('x')], { type: 'application/zip' }), 'x.zip');
  assert.equal((await upload(`/api/admin/galleries/${gallery.id}/media-upload`, bad)).status, 400);

  const pf = new FormData();
  pf.append('file', new Blob([Buffer.from('ID3')], { type: 'audio/mpeg' }), 'Jingle.mp3');
  const pfRes = await (await upload('/api/admin/portfolio/upload', pf)).json();
  assert.equal(pfRes.media_type, 'audio');
  assert.match(pfRes.url, /\.mp3$/);

  // Portfolio videos: stored as uploaded, reported as video; .m4a stays audio
  // even when the browser labels it video/mp4.
  const pv = new FormData();
  pv.append('file', new Blob([Buffer.alloc(1024)], { type: 'video/mp4' }), 'Showreel.mp4');
  const pvRes = await (await upload('/api/admin/portfolio/upload', pv)).json();
  assert.equal(pvRes.media_type, 'video');
  assert.match(pvRes.url, /\.mp4$/);
  const pm = new FormData();
  pm.append('file', new Blob([Buffer.from('x')], { type: 'video/mp4' }), 'Talk.m4a');
  const pmRes = await (await upload('/api/admin/portfolio/upload', pm)).json();
  assert.equal(pmRes.media_type, 'audio');
  assert.match(pmRes.url, /\.m4a$/);
  const pz = new FormData();
  pz.append('file', new Blob([Buffer.from('PK')], { type: 'application/zip' }), 'x.zip');
  assert.equal((await upload('/api/admin/portfolio/upload', pz)).status, 400);
});

test('drive video proxy: streams with Range from Drive, then serves the disk cache with Range', async () => {
  const { saveTokens } = await import('../server/lib/drive.js');
  saveTokens({ access_token: 'fake-token', expires_in: 3600 });
  const video = Buffer.alloc(1024 * 1024);
  for (let i = 0; i < video.length; i++) video[i] = i % 251;
  const realFetch = globalThis.fetch;
  let driveCalls = 0;
  globalThis.fetch = async (url, opts = {}) => {
    if (!String(url).startsWith('https://www.googleapis.com/drive/v3/files/vid123?alt=media')) return realFetch(url, opts);
    driveCalls++;
    const range = opts.headers?.Range;
    if (range) {
      const [, a, b] = range.match(/bytes=(\d+)-(\d*)/);
      const start = Number(a);
      const end = b ? Number(b) : video.length - 1;
      return new Response(video.subarray(start, end + 1), {
        status: 206,
        headers: { 'content-type': 'video/mp4', 'content-length': String(end - start + 1), 'content-range': `bytes ${start}-${end}/${video.length}` },
      });
    }
    return new Response(video, { headers: { 'content-type': 'video/mp4', 'content-length': String(video.length) } });
  };
  try {
    const first = await realFetch(`${base}/api/drive/image?file_id=vid123&size=full`, { headers: { range: 'bytes=100-199' } });
    assert.equal(first.status, 206);
    assert.equal(first.headers.get('content-range'), `bytes 100-199/${video.length}`);
    assert.deepEqual(Buffer.from(await first.arrayBuffer()), video.subarray(100, 200));

    // The full file lands in the disk cache in the background.
    const cacheFile = path.join(dataDir, 'drive-cache', 'vid123');
    for (let i = 0; i < 50 && !fs.existsSync(cacheFile); i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(fs.statSync(cacheFile).size, video.length);

    const callsBefore = driveCalls;
    const second = await realFetch(`${base}/api/drive/image?file_id=vid123&size=full`, { headers: { range: 'bytes=500000-500009' } });
    assert.equal(second.status, 206);
    assert.equal(second.headers.get('content-type'), 'video/mp4');
    assert.deepEqual(Buffer.from(await second.arrayBuffer()), video.subarray(500000, 500010));
    assert.equal(driveCalls, callsBefore, 'served from cache, not Drive');
  } finally {
    globalThis.fetch = realFetch;
  }
});
