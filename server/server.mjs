// Husbyggares server: skickar ut appen (dist/) och sparar husen i en mapp.
// Inga extra paket – bara Node. Starta med:  node server/server.mjs
//
// Miljövariabler:
//   PORT              port att lyssna på (standard 3002)
//   HUSBYGGARE_DATA   mapp där husen sparas (standard ./data)
//   HUSBYGGARE_DIST   mapp med den byggda appen (standard ./dist)
//   VISA_PORT         besökarnas port: bara läslänkar, inget går att ändra (saknas = av)
//   HUSBYGGARE_VISA_URL  adressen till besökarnas port utifrån, t.ex. https://dator.exempel.ts.net:10000
//
// Husen sparas som data/hus/<id>.json = { id, rev, savedAt, house }.
// Tidigare versioner läggs i data/historik/<id>/ (de 30 senaste) och borttagna hus i data/papperskorg/.
// Läslänkar: data/delningar.json = { <hemlig nyckel>: { id: <hus-id>, createdAt } }.
// Bilder till egna material sparas i data/bilder/ (namnet är bildens kontrollsumma, så samma bild sparas en gång).
import { createServer } from 'node:http';
import { promises as fs, createReadStream } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { createGzip, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3002);
const DATA = path.resolve(process.env.HUSBYGGARE_DATA || path.join(ROOT, 'data'));
const DIST = path.resolve(process.env.HUSBYGGARE_DIST || path.join(ROOT, 'dist'));
const HOUSES = path.join(DATA, 'hus');
const HISTORY = path.join(DATA, 'historik');
const TRASH = path.join(DATA, 'papperskorg');
const IMAGES = path.join(DATA, 'bilder');
const SHARES = path.join(DATA, 'delningar.json');
const VISA_PORT = Number(process.env.VISA_PORT || 0);
const VISA_URL = (process.env.HUSBYGGARE_VISA_URL || '').trim().replace(/\/+$/, '');
const KEEP_VERSIONS = 30;
const MAX_BODY = 50 * 1024 * 1024;

await Promise.all([HOUSES, HISTORY, TRASH, IMAGES].map((d) => fs.mkdir(d, { recursive: true })));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
};

const validId = (id) => /^[a-z0-9-]{4,64}$/.test(id);
const fileOf = (id) => path.join(HOUSES, `${id}.json`);
const stamp = (iso) => iso.replace(/[:.]/g, '-');

function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(data);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw Object.assign(new Error('För stort'), { status: 413 });
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Ogiltig JSON'), { status: 400 });
  }
}

const isHouse = (h) => h && typeof h === 'object' && Array.isArray(h.floors) && typeof h.name === 'string';

async function readEntry(id) {
  try {
    return JSON.parse(await fs.readFile(fileOf(id), 'utf8'));
  } catch {
    return null;
  }
}

/** Skriv atomiskt: först till en tillfällig fil, sedan byt namn */
async function writeEntry(entry) {
  const tmp = fileOf(entry.id) + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(entry));
  await fs.rename(tmp, fileOf(entry.id));
}

async function archive(old) {
  const dir = path.join(HISTORY, old.id);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${stamp(old.savedAt)}_v${old.rev}.json`), JSON.stringify(old));
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.json')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - KEEP_VERSIONS))) await fs.unlink(path.join(dir, f)).catch(() => {});
}

// Sparningar av samma hus görs en i taget
const locks = new Map();
function withLock(id, fn) {
  const prev = locks.get(id) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  locks.set(id, next.catch(() => {}));
  return next;
}

// Vilka som har ett hus öppet just nu (bara i minnet): hus-id → klient-id → { senast, osparat }
const presence = new Map();
const PRESENCE_TTL = 50 * 1000;

function othersOn(id, client) {
  const m = presence.get(id);
  if (!m) return { others: 0, dirty: 0 };
  const now = Date.now();
  let others = 0;
  let dirty = 0;
  for (const [c, p] of m) {
    if (now - p.last > PRESENCE_TTL) m.delete(c);
    else if (c !== client) {
      others++;
      if (p.dirty) dirty++;
    }
  }
  if (!m.size) presence.delete(id);
  return { others, dirty };
}

// ---------- Läslänkar ----------
const validToken = (t) => typeof t === 'string' && /^[a-f0-9]{32}$/.test(t);

/** Saknas filen finns inga länkar. Andra fel ska märkas, annars skulle nästa ändring skriva över länkarna. */
async function readShares() {
  try {
    return JSON.parse(await fs.readFile(SHARES, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
}
async function writeShares(shares) {
  await fs.writeFile(SHARES + '.tmp', JSON.stringify(shares, null, 1));
  await fs.rename(SHARES + '.tmp', SHARES);
}

/**
 * Det en besökare får se: bara det som behövs för att visa huset i 3D. Nya fält i huset följer inte med av
 * sig själva. Budget, lån, priser, checklista, lappar, texter, underlägg och rumsnamn stannar hos ägaren.
 */
function publicHouse(h) {
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
  return {
    ...pick(h, ['version', 'name', 'roof', 'va', 'basement', 'energy', 'facadeMat', 'roofMat', 'walkStart', 'equipment', 'north', 'slope', 'solar']),
    materials: (h.materials ?? []).map((m) => ({ ...pick(m, ['id', 'category', 'tile', 'dataUrl', 'color']), name: '' })),
    ...(h.plot?.pts ? { plot: { pts: h.plot.pts } } : {}),
    floors: h.floors.map((f) => ({
      ...pick(f, ['id', 'name', 'level', 'walls', 'openings', 'stairs', 'furniture', 'heating', 'el', 'breaks', 'foundations', 'paving', 'zones', 'knee', 'roofWindows', 'balconies']),
      roomTags: (f.roomTags ?? []).map((t) => ({ ...pick(t, ['id', 'at', 'type', 'floorMat', 'floorRot', 'wallMat', 'areaAs']), name: '' })),
    })),
  };
}

/** GET /api/share/<nyckel> → { savedAt, house } */
async function shareApi(req, res, token) {
  if (req.method !== 'GET') return send(res, 405, { error: 'Fel metod' });
  const shares = validToken(token) ? await readShares() : {};
  const e = Object.hasOwn(shares, token) ? await readEntry(shares[token].id) : null;
  if (!e) return send(res, 404, { error: 'Länken gäller inte längre' });
  const body = JSON.stringify({ savedAt: e.savedAt, house: publicHouse(e.house) });
  const type = { 'Content-Type': 'application/json; charset=utf-8', Vary: 'Accept-Encoding' };
  return wantsGzip(req) ? send(res, 200, gzipSync(body), { ...type, 'Content-Encoding': 'gzip' }) : send(res, 200, body, type);
}

const wantsGzip = (req) => /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));

/** /api/houses/<id>/share: GET = finns en länk? POST = skapa (samma länk om den redan finns), DELETE = stäng av */
async function houseShare(req, res, id) {
  if (!['GET', 'POST', 'DELETE'].includes(req.method)) return send(res, 405, { error: 'Fel metod' });
  return withLock('delningar', async () => {
    const shares = await readShares();
    let token = Object.keys(shares).find((t) => shares[t].id === id) ?? null;
    if (req.method === 'POST' && !token) {
      if (!(await readEntry(id))) return send(res, 404, { error: 'Huset finns inte' });
      token = randomBytes(16).toString('hex');
      shares[token] = { id, createdAt: new Date().toISOString() };
      await writeShares(shares);
    }
    if (req.method === 'DELETE' && token) {
      for (const t of Object.keys(shares)) if (shares[t].id === id) delete shares[t];
      await writeShares(shares);
      token = null;
    }
    return send(res, 200, { token, base: VISA_URL || null });
  });
}

async function api(req, res, parts) {
  // /api/health
  if (parts[0] === 'health') return send(res, 200, { ok: true });
  // /api/presence/<id>: "jag har huset öppet" (skickas var 20:e sekund). Svarar med hur många andra som har det öppet.
  // /api/images: bilder till egna material. POST { dataUrl } → { url }. GET /api/images/<namn>
  if (parts[0] === 'images') {
    if (req.method === 'POST' && !parts[1]) {
      const body = await readBody(req);
      const m = typeof body.dataUrl === 'string' && body.dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!m) return send(res, 400, { error: 'Inte en bild' });
      const bytes = Buffer.from(m[2], 'base64');
      const name = `${createHash('sha1').update(bytes).digest('hex').slice(0, 24)}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
      const file = path.join(IMAGES, name);
      if (!(await fs.stat(file).catch(() => null))) await fs.writeFile(file, bytes);
      return send(res, 200, { url: `/api/images/${name}` });
    }
    if ((req.method === 'GET' || req.method === 'HEAD') && parts[1] && /^[a-f0-9]{24}\.(jpg|png|webp)$/.test(parts[1])) {
      const file = path.join(IMAGES, parts[1]);
      const st = await fs.stat(file).catch(() => null);
      if (!st) return send(res, 404, { error: 'Bilden finns inte' });
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)], 'Content-Length': st.size, 'Cache-Control': 'public, max-age=31536000, immutable' });
      if (req.method === 'HEAD') return res.end();
      return createReadStream(file).pipe(res);
    }
    return send(res, 400, { error: 'Fel anrop' });
  }
  if (parts[0] === 'presence') {
    const id = parts[1];
    if (!id || !validId(id) || req.method !== 'POST') return send(res, 400, { error: 'Fel anrop' });
    const body = await readBody(req);
    const client = typeof body.client === 'string' ? body.client.slice(0, 40) : '';
    if (!client) return send(res, 400, { error: 'Klient saknas' });
    if (!presence.has(id)) presence.set(id, new Map());
    if (body.leave) presence.get(id).delete(client);
    else presence.get(id).set(client, { last: Date.now(), dirty: !!body.dirty });
    return send(res, 200, othersOn(id, client));
  }
  if (parts[0] === 'share') return shareApi(req, res, parts[1]);
  if (parts[0] !== 'houses') return send(res, 404, { error: 'Finns inte' });
  const id = parts[1];

  if (!id) {
    if (req.method === 'GET') {
      const list = [];
      for (const f of await fs.readdir(HOUSES)) {
        if (!f.endsWith('.json')) continue;
        const e = await readEntry(f.slice(0, -5));
        if (!e) continue;
        list.push({
          id: e.id,
          name: e.house.name,
          rev: e.rev,
          savedAt: e.savedAt,
          floors: e.house.floors.length,
        });
      }
      list.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
      return send(res, 200, list);
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (!isHouse(body.house)) return send(res, 400, { error: 'Inte ett hus' });
      const entry = { id: randomBytes(6).toString('hex'), rev: 1, savedAt: new Date().toISOString(), house: body.house };
      await writeEntry(entry);
      return send(res, 201, { id: entry.id, rev: entry.rev, savedAt: entry.savedAt });
    }
    return send(res, 405, { error: 'Fel metod' });
  }

  if (!validId(id)) return send(res, 400, { error: 'Ogiltigt id' });
  if (parts[2] === 'share') return houseShare(req, res, id);

  if (req.method === 'GET') {
    const e = await readEntry(id);
    return e ? send(res, 200, e) : send(res, 404, { error: 'Huset finns inte' });
  }
  if (req.method === 'PUT') {
    const body = await readBody(req);
    if (!isHouse(body.house)) return send(res, 400, { error: 'Inte ett hus' });
    return withLock(id, async () => {
      const old = await readEntry(id);
      // Någon annan har sparat sedan huset öppnades → fråga i stället för att skriva över
      if (old && !body.force && body.baseRev !== old.rev)
        return send(res, 409, { error: 'Huset har ändrats', rev: old.rev, savedAt: old.savedAt });
      if (old) await archive(old);
      const entry = { id, rev: (old?.rev ?? 0) + 1, savedAt: new Date().toISOString(), house: body.house };
      await writeEntry(entry);
      return send(res, 200, { id, rev: entry.rev, savedAt: entry.savedAt });
    });
  }
  if (req.method === 'DELETE') {
    return withLock(id, async () => {
      const e = await readEntry(id);
      if (!e) return send(res, 404, { error: 'Huset finns inte' });
      await fs.rename(fileOf(id), path.join(TRASH, `${id}_${stamp(new Date().toISOString())}.json`));
      return send(res, 200, { ok: true });
    });
  }
  return send(res, 405, { error: 'Fel metod' });
}

/** fallback = visa appen även för adresser som inte är en fil */
async function serveStatic(req, res, urlPath, fallback = true) {
  let rel = decodeURIComponent(urlPath);
  if (rel.endsWith('/')) rel += 'index.html';
  let file = path.join(DIST, rel);
  if (!file.startsWith(DIST + path.sep)) return send(res, 403, 'Nej');
  let st = await fs.stat(file).catch(() => null);
  if (!st || !st.isFile()) {
    if (!fallback) return send(res, 404, 'Finns inte');
    file = path.join(DIST, 'index.html');
    st = await fs.stat(file).catch(() => null);
    if (!st) return send(res, 503, 'Appen är inte byggd (dist saknas). Kör npm run build.');
  }
  const ext = path.extname(file).toLowerCase();
  // Koden packas (går mycket fortare över mobilnätet); bilder är redan packade
  const zip = ['.js', '.mjs', '.css', '.html', '.json', '.gltf', '.svg'].includes(ext) && wantsGzip(req);
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    ...(zip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : { 'Content-Length': st.size }),
    // Filerna i assets/ har versionsnummer i namnet och kan sparas länge; index.html hämtas alltid på nytt
    'Cache-Control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  if (zip) createReadStream(file).pipe(createGzip()).pipe(res);
  else createReadStream(file).pipe(res);
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname.startsWith('/api/')) {
      await api(req, res, url.pathname.slice(5).split('/').filter(Boolean));
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      await serveStatic(req, res, url.pathname);
    } else send(res, 405, 'Fel metod');
  } catch (err) {
    if (!res.headersSent) send(res, err.status ?? 500, { error: err.message });
    else res.end();
    if (!err.status) console.error(err);
  }
}).listen(PORT, () => console.log(`Husbyggare lyssnar på port ${PORT}. Husen sparas i ${DATA}`));

// Besökarnas port: det enda som svarar är ett delat hus, dess bilder och filerna som visar det.
// Husarkivet, Spara och Ta bort finns inte här, så porten kan släppas ut på internet.
if (VISA_PORT)
  createServer(async (req, res) => {
    try {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Fel metod');
      const { pathname } = new URL(req.url ?? '/', 'http://x');
      const parts = pathname.split('/').filter(Boolean);
      if (parts[0] === 'api') {
        if (parts[1] === 'share' && parts.length === 3) return await shareApi(req, res, parts[2]);
        if (parts[1] === 'images' && parts.length === 3) return await api(req, res, parts.slice(1));
        return send(res, 404, { error: 'Finns inte' });
      }
      if (parts[0] === 'visa' && parts.length === 2) return await serveStatic(req, res, '/index.html');
      if (parts.length < 2) return send(res, 404, 'Finns inte');
      return await serveStatic(req, res, pathname, false);
    } catch (err) {
      if (!res.headersSent) send(res, 500, 'Något gick fel');
      else res.end();
      console.error(err);
    }
  }).listen(VISA_PORT, () => console.log(`Läslänkar visas på port ${VISA_PORT}${VISA_URL ? ` (${VISA_URL})` : ''}`));
