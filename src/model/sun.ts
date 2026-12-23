// Sol och skugga: var solen står, och hur många timmar den når fönster, uteplats och mark en dag.
// Räknas med siktlinjer mot solen. Taket, väggarna, balkonger, träd, häckar, bilar och markens lutning skymmer.
// Grannhus, skog utanför tomten och moln finns inte med – siffrorna är soltimmar en klar dag.
import { furnDef, scaledParts } from './furniture';
import { dist, leftNormal, pointInPolygon, polygonCentroid, projectOnSegment } from './geometry';
import { JOIST } from './defaults';
import { floorBelow, floorAbove, floorElevations, sortedFloors } from './levels';
import { compassName, northDeg, planBearing, rotateCW } from './north';
import { wallDir, wallLength } from './ops';
import { groundFloorOf, pavingShape } from './paving';
import { roofModel, type P3 } from './roof';
import { buildingFootprint, detectRooms, type Room } from './rooms';
import { windowPassOpenings } from './tallwindow';
import { terrain, type Terrain } from './terrain';
import type { Floor, House, Opening, Point, Wall } from './types';
import { builtBalconies } from './balcony';
import { builtRoofWindows } from './roofwindow';
import { shiftedWall } from './wallshift';

const RAD = Math.PI / 180;
const LAT = 59;

/** Solens höjd över horisonten och kompassriktning (0 = norr, 90 = öster), i grader, mitt i månaden */
export function sunPosition(d: { hour: number; month: number }, lat = LAT): { elevation: number; azimuth: number } {
  const day = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349][d.month - 1];
  const decl = 23.44 * Math.sin((2 * Math.PI * (284 + day)) / 365);
  // Svensk tid går efter 15° öst; sommartid är en timme före
  const summer = d.month >= 4 && d.month <= 10;
  const solar = d.hour - (summer ? 1 : 0);
  const H = 15 * (solar - 12) * RAD;
  const phi = lat * RAD;
  const dl = decl * RAD;
  const sinEl = Math.sin(phi) * Math.sin(dl) + Math.cos(phi) * Math.cos(dl) * Math.cos(H);
  const elevation = Math.asin(sinEl) / RAD;
  const az = Math.atan2(-Math.sin(H), Math.tan(dl) * Math.cos(phi) - Math.sin(phi) * Math.cos(H)) / RAD;
  return { elevation, azimuth: (az + 360) % 360 };
}

/** Första och sista klockslaget då solen står minst el grader över horisonten */
export function sunUp(month: number, el = 0): [number, number] {
  let a = 24, b = 0;
  for (let h = 0; h <= 24; h += 1 / 12)
    if (sunPosition({ hour: h, month }).elevation >= el) {
      a = Math.min(a, h);
      b = Math.max(b, h);
    }
  return [a, b];
}

/** Lägre sol än så här (grader) räknas inte: då skymmer nästan alltid något längre bort */
export const MIN_SUN = 3;
/** Solen ska träffa glaset med minst den här vinkeln (grader) för att räknas som sol in i rummet */
const MIN_GLANCE = 10;
/** Sittande på uteplatsen: höjd över marken (mm) */
const SEAT = 500;

// ---------- Det som skymmer ----------

type Tri = [number, number, number, number, number, number, number, number, number];
interface Solid {
  s: 'box' | 'ball' | 'cone';
  /** Mitten i planen, lokala axlar (cos/sin), halva måtten och höjderna */
  x: number;
  y: number;
  c: number;
  sn: number;
  a: number;
  b: number;
  z0: number;
  z1: number;
}

export interface SunScene {
  house: House;
  tris: Tri[];
  /** Golv på övre våningar (balkonger och utskjutande delar) */
  flats: { z: number; poly: Point[] }[];
  box: [number, number, number, number, number, number];
  solids: Solid[];
  land: Terrain | null;
}

const isOpenAir = (r: Room | undefined) => !r || r.type === 'ute' || r.type === 'carport';
const roomIn = (rooms: Room[], p: Point) => rooms.find((r) => pointInPolygon(p, r.outline));

function fan(pts: P3[], out: Tri[]) {
  for (let i = 1; i + 1 < pts.length; i++) {
    const [a, b, c] = [pts[0], pts[i], pts[i + 1]];
    out.push([a.x, a.y, a.z, b.x - a.x, b.y - a.y, b.z - a.z, c.x - a.x, c.y - a.y, c.z - a.z]);
  }
}

const scenes = new WeakMap<House, SunScene>();

export function sunScene(house: House): SunScene {
  const hit = scenes.get(house);
  if (hit) return hit;
  const tris: Tri[] = [];
  const flats: SunScene['flats'] = [];
  const elev = floorElevations(house);
  for (const p of roofModel(house)?.polys ?? []) fan(p.pts, tris);
  for (const f of sortedFloors(house)) {
    const fe = elev.get(f.id) ?? 0;
    const above = floorAbove(house, f);
    const upper = above ? buildingFootprint(above).outer : [];
    const rooms = detectRooms(f);
    for (const w0 of f.walls) {
      if (w0.kind !== 'yttervagg' && w0.kind !== 'kallvagg') continue;
      const w = shiftedWall(f, w0);
      const m = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
      const under = upper.some((poly) => pointInPolygon(m, poly) || poly.some((q, i) => projectOnSegment(m, q, poly[(i + 1) % poly.length]).dist < 250));
      const top = fe + w.height + (under ? JOIST : 0);
      fan([{ ...w.a, z: fe }, { ...w.b, z: fe }, { ...w.b, z: top }, { ...w.a, z: top }], tris);
    }
    // Golv på övre våningar – även balkonger, som skuggar det som ligger under
    if (f.level > 0)
      for (const r of rooms) {
        if (r.type === 'luftrum') continue;
        flats.push({ z: fe - 20, poly: r.outline });
      }
  }
  for (const x of builtBalconies(house)) flats.push({ z: x.z, poly: x.poly });
  const box: SunScene['box'] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const t of tris)
    for (const [ox, oy, oz] of [[0, 0, 0], [t[3], t[4], t[5]], [t[6], t[7], t[8]]]) {
      box[0] = Math.min(box[0], t[0] + ox);
      box[1] = Math.min(box[1], t[1] + oy);
      box[2] = Math.min(box[2], t[2] + oz);
      box[3] = Math.max(box[3], t[0] + ox);
      box[4] = Math.max(box[4], t[1] + oy);
      box[5] = Math.max(box[5], t[2] + oz);
    }

  const land = terrain(house);
  const solids: Solid[] = [];
  for (const f of house.floors)
    for (const it of f.furniture ?? []) {
      // Staket släpper igenom det mesta och räknas inte
      if (!furnDef(it.type)?.outdoor || it.type === 'staket') continue;
      const z = (elev.get(f.id) ?? 0) + (f.level === 0 && land ? land.at(it.center) : 0);
      const c = Math.cos(it.rotation * RAD), sn = Math.sin(it.rotation * RAD);
      for (const p of scaledParts(it)) {
        if (p.w < 400 || p.d < 400) continue; // stammar och smådetaljer
        solids.push({
          s: p.s === 'ball' || p.s === 'cone' ? p.s : 'box',
          x: it.center.x + p.x * c - p.y * sn,
          y: it.center.y + p.x * sn + p.y * c,
          c, sn, a: p.w / 2, b: p.d / 2, z0: z + p.z0, z1: z + p.z1,
        });
      }
    }
  const out = { house, tris, flats, box, solids, land };
  scenes.set(house, out);
  return out;
}

export interface SunRay {
  hour: number;
  /** Riktning mot solen: x/y som i planen, z uppåt (enhetsvektor) */
  d: P3;
}

/** Solens riktning var step:e timme under dagen (mitt i varje tidssteg) */
export function sunRays(house: House, month: number, step: number): SunRay[] {
  const out: SunRay[] = [];
  for (let h = step / 2; h < 24; h += step) {
    const { elevation, azimuth } = sunPosition({ hour: h, month });
    if (elevation < MIN_SUN) continue;
    const v = rotateCW({ x: 0, y: -1 }, northDeg(house) + azimuth);
    const c = Math.cos(elevation * RAD);
    out.push({ hour: h, d: { x: v.x * c, y: v.y * c, z: Math.sin(elevation * RAD) } });
  }
  return out;
}

function slab(o: number, d: number, lo: number, hi: number, t: [number, number]) {
  if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
  const a = (lo - o) / d, b = (hi - o) / d;
  t[0] = Math.max(t[0], Math.min(a, b));
  t[1] = Math.min(t[1], Math.max(a, b));
  return t[0] <= t[1];
}

function hitsSolid(q: Solid, p: P3, d: P3): boolean {
  const px = p.x - q.x, py = p.y - q.y;
  const ox = px * q.c + py * q.sn, oy = -px * q.sn + py * q.c;
  const dx = d.x * q.c + d.y * q.sn, dy = -d.x * q.sn + d.y * q.c;
  if (q.s === 'box') {
    const t: [number, number] = [0, Infinity];
    return slab(ox, dx, -q.a, q.a, t) && slab(oy, dy, -q.b, q.b, t) && slab(p.z, d.z, q.z0, q.z1, t);
  }
  const h = q.z1 - q.z0;
  // Klot: (x/a)² + (y/b)² + (z/r)² = 1. Kon: (x/a)² + (y/b)² = ((z1 − z)/h)²
  const ball = q.s === 'ball';
  const r = ball ? h / 2 : h;
  const oz = (ball ? p.z - (q.z0 + q.z1) / 2 : q.z1 - p.z) / r;
  const dz = (ball ? d.z : -d.z) / r;
  const s = ball ? 1 : -1;
  const X = ox / q.a, Y = oy / q.b, U = dx / q.a, V = dy / q.b;
  const A = U * U + V * V + s * dz * dz;
  const B = 2 * (X * U + Y * V + s * oz * dz);
  const C = X * X + Y * Y + s * oz * oz - (ball ? 1 : 0);
  const D = B * B - 4 * A * C;
  if (D < 0 || Math.abs(A) < 1e-18) return false;
  const sq = Math.sqrt(D);
  return [(-B - sq) / (2 * A), (-B + sq) / (2 * A)].some((t) => {
    const z = p.z + t * d.z;
    return t > 0 && z >= q.z0 && z <= q.z1;
  });
}

/** Skyms solen i riktningen d, sett från punkten p? */
export function shaded(sc: SunScene, p: P3, d: P3): boolean {
  const t: [number, number] = [0, Infinity];
  const b = sc.box;
  if (slab(p.x, d.x, b[0], b[3], t) && slab(p.y, d.y, b[1], b[4], t) && slab(p.z, d.z, b[2], b[5], t))
    for (const q of sc.tris) {
      const hx = d.y * q[8] - d.z * q[7], hy = d.z * q[6] - d.x * q[8], hz = d.x * q[7] - d.y * q[6];
      const a = q[3] * hx + q[4] * hy + q[5] * hz;
      if (Math.abs(a) < 1e-9) continue;
      const sx = p.x - q[0], sy = p.y - q[1], sz = p.z - q[2];
      const u = (sx * hx + sy * hy + sz * hz) / a;
      if (u < 0 || u > 1) continue;
      const qx = sy * q[5] - sz * q[4], qy = sz * q[3] - sx * q[5], qz = sx * q[4] - sy * q[3];
      const v = (d.x * qx + d.y * qy + d.z * qz) / a;
      if (v < 0 || u + v > 1) continue;
      if ((q[6] * qx + q[7] * qy + q[8] * qz) / a > 1) return true;
    }
  for (const f of sc.flats) {
    const k = (f.z - p.z) / d.z;
    if (k > 0 && pointInPolygon({ x: p.x + d.x * k, y: p.y + d.y * k }, f.poly)) return true;
  }
  if (sc.solids.some((q) => hitsSolid(q, p, d))) return true;
  if (sc.land) {
    const flat = Math.hypot(d.x, d.y);
    for (const m of [2000, 4000, 7000, 11000, 16000, 24000, 35000, 50000, 70000])
      if (sc.land.at({ x: p.x + (d.x / flat) * m, y: p.y + (d.y / flat) * m }) > p.z + (d.z / flat) * m) return true;
  }
  return false;
}

// ---------- Soltimmar ----------

/** Sol från – till, i timmar */
export type Span = [number, number];
export interface SunHours {
  hours: number;
  spans: Span[];
}

const DAY_STEP = 1 / 6;

function collect(rays: SunRay[], lit: (r: SunRay) => boolean, step = DAY_STEP): SunHours {
  const spans: Span[] = [];
  let n = 0;
  for (const r of rays) {
    if (!lit(r)) continue;
    n++;
    const last = spans.at(-1);
    if (last && Math.abs(last[1] - (r.hour - step / 2)) < 1e-6) last[1] = r.hour + step / 2;
    else spans.push([r.hour - step / 2, r.hour + step / 2]);
  }
  return { hours: n * step, spans };
}

/** Punkter strax utanför ett fönster, och riktningen ut – eller null om öppningen inte vetter ut */
function glassPoints(f: Floor, rooms: Room[], fe: number, w0: Wall, o: Opening) {
  const w = shiftedWall(f, w0);
  const u = wallDir(w), nl = leftNormal(u);
  const at = (s: number, k: number): Point => ({ x: w.a.x + u.x * s + nl.x * k, y: w.a.y + u.y * s + nl.y * k });
  const off = w.thickness / 2 + 60;
  const L = roomIn(rooms, at(o.offset, off)), R = roomIn(rooms, at(o.offset, -off));
  if (isOpenAir(L) === isOpenAir(R)) return null;
  const side = isOpenAir(L) ? 1 : -1;
  const pts: P3[] = [];
  for (const i of [1, 3, 5])
    for (const j of [1, 3, 5]) pts.push({ ...at(o.offset + (i / 6 - 0.5) * o.width, side * (w.thickness / 2 + 30)), z: fe + o.sill + (o.height * j) / 6 });
  return { room: (side === 1 ? R : L)!, n: { x: nl.x * side, y: nl.y * side }, pts };
}

const isGlass = (o: Opening, w: Wall) => o.kind === 'fonster' || (o.kind === 'skjutdorr' && (o.model ?? (w.kind === 'yttervagg' ? 'glas' : 'vagghangd')) === 'glas');

export interface RoomSun extends SunHours {
  floor: Floor;
  room: Room;
  /** Antal fönster och glasdörrar som vetter ut */
  windows: number;
  /** Vilka väderstreck fönstren vetter mot */
  faces: string[];
}

/** Rum där sol genom fönstren är intressant */
const LIVING = new Set(['vardagsrum', 'kok', 'sovrum', 'kontor', 'uterum', 'hall', 'ovrigt', 'badrum']);

/** Soltimmar per rum: solen når in genom minst en tredjedel av något fönster */
export function roomSun(house: House, month: number): RoomSun[] {
  const sc = sunScene(house);
  const rays = sunRays(house, month, DAY_STEP);
  const elev = floorElevations(house);
  const minDot = Math.sin(MIN_GLANCE * RAD);
  return sortedFloors(house).reverse().flatMap((f) => {
    const rooms = detectRooms(f);
    const fe = elev.get(f.id) ?? 0;
    const glass = [...f.openings, ...windowPassOpenings(house, f, floorBelow(house, f))].flatMap((o) => {
      const w = f.walls.find((x) => x.id === o.wallId);
      const g = w && isGlass(o, w) ? glassPoints(f, rooms, fe, w, o) : null;
      return g ? [{ ...g, n: { ...g.n, z: 0 } }] : [];
    });
    // Takfönster: glasets riktning är snett uppåt
    for (const w of builtRoofWindows(house)) {
      const room = w.floor.id === f.id ? roomIn(rooms, w.rw.at) : null;
      if (!room) continue;
      const cos = w.n.z;
      const pts = [-1, 0, 1].flatMap((i) =>
        [-1, 0, 1].map((j) => {
          const s = (i * w.rw.width) / 3, t = (j * w.rw.length) / 3;
          return {
            x: w.c.x + w.a.x * s + w.u.x * t * cos + w.n.x * 90,
            y: w.c.y + w.a.y * s + w.u.y * t * cos + w.n.y * 90,
            z: w.c.z + t * Math.sin((w.pitch * Math.PI) / 180) + w.n.z * 90,
          };
        }),
      );
      glass.push({ room, n: w.n, pts });
    }
    return rooms
      .filter((r) => !isOpenAir(r) && r.type !== 'luftrum')
      .map((room) => {
        const own = glass.filter((g) => g.room === room);
        const sun = collect(rays, (r) =>
          own.some((g) => {
            if (g.n.x * r.d.x + g.n.y * r.d.y + g.n.z * r.d.z < minDot) return false;
            let free = 0;
            for (const p of g.pts) if (underground(sc, p) || shaded(sc, p, r.d)) continue; else if (++free >= 3) return true;
            return false;
          }),
        );
        return { floor: f, room, windows: own.length, faces: [...new Set(own.map((g) => (g.n.z > 0.98 ? 'uppåt' : compassName(planBearing(house, g.n)))))], ...sun };
      })
      .filter((r) => r.windows > 0 || LIVING.has(r.room.type))
      .sort((a, b) => b.hours - a.hours);
  });
}

const landAt = (sc: SunScene, p: Point) => sc.land?.at(p) ?? 0;
const underground = (sc: SunScene, p: P3) => p.z < landAt(sc, p);

/** Soltimmar i en punkt på marken (sitthöjd) */
export function spotSun(house: House, month: number, p: Point): SunHours {
  const sc = sunScene(house);
  const q = { ...p, z: landAt(sc, p) + SEAT };
  return collect(sunRays(house, month, DAY_STEP), (r) => !shaded(sc, q, r.d));
}

export interface PlaceSun extends SunHours {
  key: string;
  name: string;
  at: Point;
}

/** Ytor ute som är ritade: rum av typen Ute (altan, balkong) och ytor med plattor. Sol när minst halva ytan har sol. */
export function outdoorSun(house: House, month: number): PlaceSun[] {
  const sc = sunScene(house);
  const rays = sunRays(house, month, DAY_STEP);
  const elev = floorElevations(house);
  const areas: { key: string; name: string; poly: Point[]; z: (p: Point) => number }[] = [];
  for (const f of house.floors) {
    const fe = elev.get(f.id) ?? 0;
    for (const r of detectRooms(f)) if (r.type === 'ute') areas.push({ key: f.id + r.key, name: r.name, poly: r.inner, z: () => fe + SEAT });
  }
  const balcs = builtBalconies(house);
  balcs.forEach((x, i) => areas.push({ key: x.b.id, name: balcs.length > 1 ? `Balkong ${i + 1}` : 'Balkong', poly: x.poly, z: () => x.z + SEAT }));
  const slabs = (groundFloorOf(house)?.paving ?? []).filter((p) => p.mat === 'plattor' && p.kind !== 'vag');
  slabs.forEach((p, i) => areas.push({ key: p.id, name: slabs.length > 1 ? `Plattor ${i + 1}` : 'Plattor', poly: pavingShape(p).outer, z: (q) => landAt(sc, q) + SEAT }));
  return areas.map((a) => {
    const xs = a.poly.map((p) => p.x), ys = a.poly.map((p) => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pts: P3[] = [];
    for (let i = 0; i < 5; i++)
      for (let j = 0; j < 5; j++) {
        const p = { x: x0 + ((x1 - x0) * (i + 0.5)) / 5, y: y0 + ((y1 - y0) * (j + 0.5)) / 5 };
        if (pointInPolygon(p, a.poly)) pts.push({ ...p, z: a.z(p) });
      }
    const sun = collect(rays, (r) => pts.length > 0 && pts.filter((p) => !shaded(sc, p, r.d)).length * 2 >= pts.length);
    return { key: a.key, name: a.name, at: polygonCentroid(a.poly), ...sun };
  });
}

// ---------- Solkartan ----------

export interface SunMap {
  x0: number;
  y0: number;
  step: number;
  nx: number;
  ny: number;
  /** Soltimmar per ruta, NaN där huset står */
  v: Float32Array;
}

const MAP_STEP = 0.25;

/** Tom karta över marken runt huset. Fylls en rad i taget med sunMapRow så att appen inte låser sig. */
export function sunMapGrid(house: House): SunMap | null {
  const pts = house.floors.flatMap((f) => f.walls.flatMap((w) => [w.a, w.b]));
  if (!pts.length) return null;
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const M = 9000;
  const x0 = Math.min(...xs) - M, y0 = Math.min(...ys) - M;
  const W = Math.max(...xs) + M - x0, H = Math.max(...ys) + M - y0;
  const step = Math.max(300, Math.sqrt((W * H) / 9000));
  const nx = Math.ceil(W / step), ny = Math.ceil(H / step);
  return { x0, y0, step, nx, ny, v: new Float32Array(nx * ny).fill(NaN) };
}

export function sunMapRow(house: House, m: SunMap, rays: SunRay[], row: number, indoor: Point[][]) {
  const sc = sunScene(house);
  for (let i = 0; i < m.nx; i++) {
    const p = { x: m.x0 + (i + 0.5) * m.step, y: m.y0 + (row + 0.5) * m.step };
    if (indoor.some((poly) => pointInPolygon(p, poly))) continue;
    const q = { ...p, z: landAt(sc, p) + SEAT };
    let n = 0;
    for (const r of rays) if (!shaded(sc, q, r.d)) n++;
    m.v[row * m.nx + i] = n * MAP_STEP;
  }
}
export const mapRays = (house: House, month: number) => sunRays(house, month, MAP_STEP);

/** Rummen i markplan som är inomhus (där räknas ingen marksol) */
export function indoorPolys(house: House): Point[][] {
  const g = groundFloorOf(house);
  return g ? detectRooms(g).filter((r) => !isOpenAir(r)).map((r) => r.outline) : [];
}

/** Bra plats för en uteplats: mest sol inom fyra meter från huset, helst nära en dörr */
export function bestSpot(house: House, m: SunMap): { p: Point; hours: number } | null {
  const g = groundFloorOf(house);
  if (!g) return null;
  const polys = indoorPolys(house);
  const rooms = detectRooms(g);
  const doors = g.openings.flatMap((o) => {
    const w = g.walls.find((x) => x.id === o.wallId);
    if (!w || wallLength(w) < 1 || (o.kind !== 'dorr' && o.kind !== 'skjutdorr')) return [];
    const q = glassPoints(g, rooms, 0, w, o);
    return q && !['garage', 'forrad', 'teknik'].includes(q.room.type) ? [q.pts[4]] : [];
  });
  let best: { p: Point; hours: number; score: number } | null = null;
  const k = Math.max(1, Math.round(900 / m.step));
  for (let j = k; j < m.ny - k; j++)
    for (let i = k; i < m.nx - k; i++) {
      const p = { x: m.x0 + (i + 0.5) * m.step, y: m.y0 + (j + 0.5) * m.step };
      const edge = Math.min(...polys.flatMap((poly) => poly.map((q, n) => projectOnSegment(p, q, poly[(n + 1) % poly.length]).dist)));
      if (edge < 1500 || edge > 4000) continue;
      // Hela uteplatsen (ungefär 2–3 m bred) ska ha sol
      let sum = 0;
      for (const a of [-k, 0, k]) for (const b of [-k, 0, k]) sum += m.v[(j + b) * m.nx + i + a];
      const hours = sum / 9;
      if (!(hours > 0)) continue;
      const score = hours - (doors.length ? Math.min(...doors.map((q) => dist(p, q))) / 5000 : 0);
      if (!best || score > best.score) best = { p, hours, score };
    }
  return best;
}
