// Husbyggares server: skickar ut appen (dist/) och sparar husen i en mapp.
// Inga extra paket – bara Node. Starta med:  node server/server.mjs
//
// Miljövariabler:
//   PORT              port att lyssna på (standard 3002)
//   HUSBYGGARE_DATA   mapp där husen sparas (standard ./data)
//   HUSBYGGARE_DIST   mapp med den byggda appen (standard ./dist)
//
// Husen sparas som data/hus/<id>.json = { id, rev, savedAt, house }.
// Tidigare versioner läggs i data/historik/<id>/ (de 30 senaste) och borttagna hus i data/papperskorg/.
import { createServer } from 'node:http';
import { promises as fs, createReadStream } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3002);
const DATA = path.resolve(process.env.HUSBYGGARE_DATA || path.join(ROOT, 'data'));
const DIST = path.resolve(process.env.HUSBYGGARE_DIST || path.join(ROOT, 'dist'));
const HOUSES = path.join(DATA, 'hus');
const HISTORY = path.join(DATA, 'historik');
const TRASH = path.join(DATA, 'papperskorg');
const KEEP_VERSIONS = 30;
const MAX_BODY = 50 * 1024 * 1024;

await Promise.all([HOUSES, HISTORY, TRASH].map((d) => fs.mkdir(d, { recursive: true })));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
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

async function api(req, res, parts) {
  // /api/health
  if (parts[0] === 'health') return send(res, 200, { ok: true });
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

async function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath);
  if (rel.endsWith('/')) rel += 'index.html';
  let file = path.join(DIST, rel);
  if (!file.startsWith(DIST)) return send(res, 403, 'Nej');
  let st = await fs.stat(file).catch(() => null);
  if (!st || !st.isFile()) {
    file = path.join(DIST, 'index.html');
    st = await fs.stat(file).catch(() => null);
    if (!st) return send(res, 503, 'Appen är inte byggd (dist saknas). Kör npm run build.');
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Content-Length': st.size,
    // Filerna i assets/ har versionsnummer i namnet och kan sparas länge; index.html hämtas alltid på nytt
    'Cache-Control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(file).pipe(res);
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
