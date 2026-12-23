// Kontroll av planlösningen: går det att ta sig fram, är passagerna breda nog, slår dörrarna i något,
// får rummen dagsljus, finns det förvaring, ligger sovrummen nära bullriga rum och fungerar huset för
// den som sitter i rullstol. Allt räknas fram ur ritningen – inget sparas.
//
// Måtten är tumregler och Boverkets allmänna råd (BBR), inte ett intyg. Passagerna mäts i ett rutnät
// med 5 cm rutor: för varje ruta räknas avståndet till närmaste vägg eller möbel, och sedan söks den
// bredaste vägen mellan rummets dörrar. Det smalaste stället på den vägen är passagens bredd.
import { roomTypeInfo, STAIR_RULES } from './defaults';
import { furnCorners, furnDef, toPlan } from './furniture';
import { add, cross, dist, dot, leftNormal, mul, normalize, pointInPolygon, projectOnSegment, sub } from './geometry';
import { floorToFloor, isSpiral, spiralHeadroom, stairBuild, stairGeometry, treadT, type StairGeom } from './levels';
import { wallDir } from './ops';
import { detectRooms, roomAt, type Room } from './rooms';
import type { Floor, Furniture, House, Opening, Point, RoomType, Stair, Wall } from './types';
import { isOuterKind } from './types';
import { builtRoofWindows, roofGlass } from './roofwindow';
import { wallHalves } from './wallshift';

export type PlanCat = 'vag' | 'passage' | 'trappa' | 'dorr' | 'mobler' | 'ljus' | 'brand' | 'ljud' | 'forvaring' | 'tillganglighet';

export const PLAN_CATS: { id: PlanCat; label: string }[] = [
  { id: 'vag', label: 'Att ta sig mellan rummen' },
  { id: 'passage', label: 'Trånga passager' },
  { id: 'trappa', label: 'Trappor' },
  { id: 'dorr', label: 'Dörrar' },
  { id: 'mobler', label: 'Plats framför möblerna' },
  { id: 'ljus', label: 'Dagsljus' },
  { id: 'brand', label: 'Ta sig ut vid brand' },
  { id: 'ljud', label: 'Ljud' },
  { id: 'forvaring', label: 'Förvaring' },
  { id: 'tillganglighet', label: 'Tillgänglighet (rullstol)' },
];

export interface PlanIssue {
  key: string;
  cat: PlanCat;
  level: 'warn' | 'info';
  text: string;
  floorId?: string;
  /** Var på ritningen det gäller */
  at?: Point;
  /** Uppmätt fri bredd (mm) – visas vid markeringen */
  width?: number;
  /** Möbler och dörrar som knappen Åtgärda får prova att flytta eller vända */
  fix?: PlanFix;
}

export interface PlanFix {
  floorId: string;
  furn?: string[];
  door?: string[];
}

/** Möbler (id) närmast en punkt, högst n stycken */
const furnNear = (obst: Obstacle[], p: Point, within: number, n = 3) =>
  obst
    .filter((o) => o.f)
    .map((o) => ({ id: o.f!.id, d: dist(p, nearestOnPoly(p, o.poly)) }))
    .filter((x) => x.d < within)
    .sort((a, b) => a.d - b.d)
    .slice(0, n)
    .map((x) => x.id);

/** Tumregler och Boverkets råd (mm) */
export const PLAN_RULES = {
  /** Passage som knappt går att ta sig igenom */
  tight: 600,
  /** Fri bredd för rullstol och rollator */
  wheel: 800,
  /** Vändyta för rullstol inomhus (BBR 3:1, Ø 1,3 m) */
  turn: 1300,
  /** Dörr (karmmått) som ger ca 80 cm fri passage */
  door: 900,
  /** Fönsterglas minst 10 % av golvarean (BBR 6:322) */
  glass: 0.1,
};

const CELL = 50;
const LIVING: RoomType[] = ['vardagsrum', 'kok', 'sovrum', 'kontor'];
/** Rum man inte vill behöva gå igenom för att komma till ett annat rum */
const PRIVATE: RoomType[] = ['sovrum', 'badrum', 'wc', 'kladkammare'];
const OUTSIDE_LIKE: RoomType[] = ['ute', 'carport'];
const NOISY: Partial<Record<RoomType, string>> = { tvatt: 'tvättstugan', teknik: 'teknikrummet', garage: 'garaget' };
/** Möbler som inte räknas som hinder: mattor, stolar (flyttas undan) och det som hänger högt på väggen */
export const NOT_OBSTACLE = new Set(['matta', 'stol', 'kontorsstol', 'overskap', 'koksflakt', 'koksflakto', 'spegel', 'helspegel']);

/** Plats som behövs framför möbler: [varning under, tips under] i mm */
const FRONT_NEED: Record<string, { warn: number; info: number; what: string }> = {
  kok: { warn: 700, info: 1000, what: 'köksbänken' },
  forvaring: { warn: 500, info: 700, what: '' },
  bad: { warn: 500, info: 700, what: '' },
  skrivbord: { warn: 550, info: 700, what: 'skrivbordet' },
  sang: { warn: 400, info: 600, what: 'sängen' },
};
const frontGroup = (t: string): keyof typeof FRONT_NEED | null => {
  if (['kokbank', 'diskbank', 'spis', 'hallflakt', 'ugnsskap', 'kyl', 'diskmaskin'].includes(t)) return 'kok';
  if (['garderob', 'byra', 'bokhylla'].includes(t)) return 'forvaring';
  if (['wc', 'handfat', 'dusch', 'badkar', 'tvattmaskin', 'tvattpelare', 'torktumlare'].includes(t)) return 'bad';
  if (t === 'skrivbord') return 'skrivbord';
  if (t.startsWith('sang')) return 'sang';
  return null;
};

const cm = (mm: number) => `${Math.round(mm / 50) * 5} cm`;
const m2 = (v: number) => v.toLocaleString('sv-SE', { maximumFractionDigits: 1 });
const isOutside = (r: Room | null) => !r || OUTSIDE_LIKE.includes(r.type);
const usable = (r: Room) => r.type !== 'luftrum' && !OUTSIDE_LIKE.includes(r.type);
const furnName = (f: Furniture) => (furnDef(f.type)?.name ?? 'möbeln').toLowerCase();

// ---------------------------------------------------------------- geometri för öppningar

interface Gap {
  o: Opening;
  w: Wall;
  c: Point;
  dir: Point;
  n: Point;
  /** Punkter en bit in i rummet på var sida (vänster om a→b, höger) */
  pL: Point;
  pR: Point;
  halves: { left: number; right: number };
}

function gapOf(floor: Floor, o: Opening): Gap | null {
  const w = floor.walls.find((x) => x.id === o.wallId);
  if (!w) return null;
  const dir = wallDir(w);
  const n = leftNormal(dir);
  const c = add(w.a, mul(dir, o.offset));
  const halves = wallHalves(floor, w);
  return { o, w, c, dir, n, halves, pL: add(c, mul(n, halves.left + 250)), pR: sub(c, mul(n, halves.right + 250)) };
}

/** Fönsterglasets yta (m²) ungefär: karmmåttet minus karm och bågar */
function glassArea(o: Opening): number {
  if (o.kind === 'fonster') {
    const sashes = o.sashes ?? (o.width < 800 ? 1 : 2);
    const a = Math.max(0, o.width - 140) * Math.max(0, o.height - 140) * (1 - 0.06 * (sashes - 1));
    const shape = o.shape === 'rund' ? Math.PI / 4 : o.shape === 'triangel' ? 0.5 : o.shape === 'halvcirkel' ? Math.PI / 4 : 1;
    return (a * shape) / 1e6;
  }
  if (o.kind === 'skjutdorr' && (o.model ?? 'glas') === 'glas') return (Math.max(0, o.width - 250) * Math.max(0, o.height - 250) * 0.9) / 1e6;
  return 0;
}

/** Går fönstret att ta sig ut genom vid brand? (BBR 5:323: fri öppning ≥ 0,5 × 0,6 m, summa ≥ 1,5 m, underkant ≤ 1,2 m) */
function escapeOk(o: Opening): boolean {
  if (o.kind === 'skjutdorr' || o.kind === 'dorr') return true;
  if (o.kind !== 'fonster' || o.shape) return false;
  const sashes = o.sashes ?? (o.width < 800 ? 1 : 2);
  const fw = o.width / sashes - 120;
  const fh = o.height - 150;
  return Math.min(fw, fh) >= 500 && Math.max(fw, fh) >= 600 && fw + fh >= 1500 && o.sill + 75 <= 1200;
}

// ---------------------------------------------------------------- hinder och avstånd

interface Seg {
  a: Point;
  b: Point;
}
interface Obstacle {
  poly: Point[];
  name: string;
  f?: Furniture;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const obstacle = (poly: Point[], name: string, f?: Furniture): Obstacle => ({
  poly,
  name,
  f,
  minX: Math.min(...poly.map((p) => p.x)),
  maxX: Math.max(...poly.map((p) => p.x)),
  minY: Math.min(...poly.map((p) => p.y)),
  maxY: Math.max(...poly.map((p) => p.y)),
});

const polySegs = (poly: Point[]): Seg[] => poly.map((a, i) => ({ a, b: poly[(i + 1) % poly.length] }));

/** Avstånd längs en stråle till ett segment (Infinity om den missar) */
function rayHit(o: Point, d: Point, s: Seg): number {
  const e = sub(s.b, s.a);
  const den = cross(d, e);
  if (Math.abs(den) < 1e-9) return Infinity;
  const w = sub(s.a, o);
  const t = cross(w, e) / den;
  const u = cross(w, d) / den;
  return t > 0.5 && u >= -1e-6 && u <= 1 + 1e-6 ? t : Infinity;
}

/** Väggarnas ytor på en våning, med glapp där dörrar och öppningar sitter */
function wallFaces(floor: Floor): Seg[] {
  const out: Seg[] = [];
  for (const w of floor.walls) {
    if (w.kind === 'oppen') continue;
    const L = dist(w.a, w.b);
    if (L < 1) continue;
    const dir = wallDir(w);
    const n = leftNormal(dir);
    const h = wallHalves(floor, w);
    const cuts = floor.openings
      .filter((o) => o.wallId === w.id && o.kind !== 'fonster')
      .map((o) => [o.offset - o.width / 2, o.offset + o.width / 2] as [number, number])
      .sort((x, y) => x[0] - y[0]);
    const parts: [number, number][] = [];
    let t = 0;
    for (const [c0, c1] of cuts) {
      if (c0 > t) parts.push([t, c0]);
      t = Math.max(t, c1);
    }
    if (t < L) parts.push([t, L]);
    for (const [t0, t1] of parts)
      for (const off of [h.left, -h.right]) {
        const base = add(w.a, mul(n, off));
        out.push({ a: add(base, mul(dir, t0)), b: add(base, mul(dir, t1)) });
      }
    // Väggändarna
    for (const [p, t0] of [[w.a, 0], [w.b, L]] as [Point, number][]) {
      void t0;
      out.push({ a: add(p, mul(n, h.left)), b: sub(p, mul(n, h.right)) });
    }
  }
  return out;
}

// ---------------------------------------------------------------- bredaste vägen i ett rutnät

/** Binär max-heap med värde och rutindex */
export class MaxHeap {
  private v = new Float64Array(1024);
  private i = new Int32Array(1024);
  n = 0;
  push(val: number, idx: number) {
    if (this.n === this.v.length) {
      const v = new Float64Array(this.n * 2), i = new Int32Array(this.n * 2);
      v.set(this.v);
      i.set(this.i);
      this.v = v;
      this.i = i;
    }
    const v = this.v, ii = this.i;
    let k = this.n++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (v[p] >= val) break;
      v[k] = v[p];
      ii[k] = ii[p];
      k = p;
    }
    v[k] = val;
    ii[k] = idx;
  }
  /** Tar ut största; värdet hamnar i topVal och index returneras (−1 när tom) */
  topVal = 0;
  pop(): number {
    if (!this.n) return -1;
    const v = this.v, ii = this.i;
    const idx = ii[0];
    this.topVal = v[0];
    const n = --this.n;
    const lv = v[n], li = ii[n];
    let k = 0;
    for (;;) {
      const l = 2 * k + 1;
      if (l >= n) break;
      const m = l + 1 < n && v[l + 1] > v[l] ? l + 1 : l;
      if (v[m] <= lv) break;
      v[k] = v[m];
      ii[k] = ii[m];
      k = m;
    }
    v[k] = lv;
    ii[k] = li;
    return idx;
  }
}

interface Entry {
  p: Point;
  label: string;
}

interface Grid {
  nx: number;
  ny: number;
  x0: number;
  y0: number;
  /** Avstånd till närmaste vägg eller möbel; -1 = ingen golvyta */
  c: Float32Array;
  /** Alla kanter som räknats (väggar och möbler) */
  segs: Seg[];
}

function buildGrid(inner: Point[], segs: Seg[], obst: Obstacle[]): Grid {
  const xs = inner.map((p) => p.x), ys = inner.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const nx = Math.max(1, Math.ceil((Math.max(...xs) - x0) / CELL));
  const ny = Math.max(1, Math.ceil((Math.max(...ys) - y0) / CELL));
  const c = new Float32Array(nx * ny).fill(-1);
  const near = obst.filter((o) => o.maxX >= x0 && o.minX <= x0 + nx * CELL && o.maxY >= y0 && o.minY <= y0 + ny * CELL);
  const all = [...segs, ...near.flatMap((o) => polySegs(o.poly))];
  // Segmenten som tal i en rad (snabbare än objekt – det här körs för tiotusentals rutor)
  const S = new Float64Array(all.length * 5);
  all.forEach((s, k) => {
    const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
    S.set([s.a.x, s.a.y, dx, dy, dx * dx + dy * dy || 1], k * 5);
  });
  for (let gy = 0; gy < ny; gy++)
    for (let gx = 0; gx < nx; gx++) {
      const p = { x: x0 + (gx + 0.5) * CELL, y: y0 + (gy + 0.5) * CELL };
      if (!pointInPolygon(p, inner)) continue;
      if (near.some((o) => p.x >= o.minX && p.x <= o.maxX && p.y >= o.minY && p.y <= o.maxY && pointInPolygon(p, o.poly))) continue;
      let d2 = Infinity;
      for (let k = 0; k < S.length; k += 5) {
        const qx = p.x - S[k], qy = p.y - S[k + 1];
        let t = (qx * S[k + 2] + qy * S[k + 3]) / S[k + 4];
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = qx - t * S[k + 2], ey = qy - t * S[k + 3];
        const v = ex * ex + ey * ey;
        if (v < d2) d2 = v;
      }
      c[gy * nx + gx] = Math.sqrt(d2);
    }
  return { nx, ny, x0, y0, c, segs: all };
}

const cellOf = (g: Grid, p: Point) => {
  const gx = Math.floor((p.x - g.x0) / CELL), gy = Math.floor((p.y - g.y0) / CELL);
  return gx < 0 || gy < 0 || gx >= g.nx || gy >= g.ny ? -1 : gy * g.nx + gx;
};
const cellPt = (g: Grid, i: number): Point => ({ x: g.x0 + ((i % g.nx) + 0.5) * CELL, y: g.y0 + (Math.floor(i / g.nx) + 0.5) * CELL });

/** Närmaste fria ruta inom 20 cm */
function seedCell(g: Grid, p: Point): number {
  let best = -1, bd = Infinity;
  const c0 = cellOf(g, p);
  const gx0 = c0 >= 0 ? c0 % g.nx : Math.round((p.x - g.x0) / CELL), gy0 = c0 >= 0 ? Math.floor(c0 / g.nx) : Math.round((p.y - g.y0) / CELL);
  for (let dy = -4; dy <= 4; dy++)
    for (let dx = -4; dx <= 4; dx++) {
      const gx = gx0 + dx, gy = gy0 + dy;
      if (gx < 0 || gy < 0 || gx >= g.nx || gy >= g.ny) continue;
      const i = gy * g.nx + gx;
      if (g.c[i] <= 0) continue;
      const d = dist(cellPt(g, i), p);
      if (d < bd && d <= 200) (bd = d), (best = i);
    }
  return best;
}

/** Bredaste vägen från en ruta: för varje ruta det smalaste stället på bästa vägen dit */
function widest(g: Grid, w: Float32Array, src: number) {
  const best = new Float32Array(w.length).fill(-1);
  const parent = new Int32Array(w.length).fill(-1);
  const heap = new MaxHeap();
  best[src] = Infinity;
  heap.push(Infinity, src);
  for (let i = heap.pop(); i >= 0; i = heap.pop()) {
    const val = heap.topVal;
    if (val < best[i]) continue;
    const gx = i % g.nx, gy = (i / g.nx) | 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const x = gx + dx, y = gy + dy;
        if (x < 0 || y < 0 || x >= g.nx || y >= g.ny) continue;
        const j = y * g.nx + x;
        if (w[j] <= 0) continue;
        // Diagonalt bara om båda grannrutorna är fria (inte genom ett hörn)
        if (dx && dy && (w[gy * g.nx + x] <= 0 || w[y * g.nx + gx] <= 0)) continue;
        const nv = Math.min(val, w[j]);
        if (nv > best[j]) {
          best[j] = nv;
          parent[j] = i;
          heap.push(nv, j);
        }
      }
  }
  return { best, parent };
}

// ---------------------------------------------------------------- själva kontrollen

interface FloorCtx {
  floor: Floor;
  rooms: Room[];
  phys: Room[];
  gaps: Gap[];
  faces: Seg[];
  obst: Obstacle[];
  /** Trappor upp från våningen: konturen, nedre och övre änden */
  stairs: { outline: Point[]; bottom: Point; top: Point; s: Stair; g: StairGeom }[];
}

const cache = new WeakMap<House, PlanIssue[]>();

export function planCheck(house: House): PlanIssue[] {
  const hit = cache.get(house);
  if (hit) return hit;
  const out = runCheck(house);
  cache.set(house, out);
  return out;
}

function runCheck(house: House): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const add_ = (i: Omit<PlanIssue, 'key'>) => {
    const key = `${i.cat}|${i.floorId ?? ''}|${i.text}`;
    if (!issues.some((x) => x.key === key)) issues.push({ ...i, key });
  };
  const floors = house.floors.slice().sort((a, b) => a.level - b.level).filter((f) => f.walls.length);
  if (!floors.length) return issues;
  const multi = floors.length > 1;
  const onFloor = (f: Floor) => (multi ? ` (${f.name})` : '');

  // --- Underlag per våning
  const ctx = new Map<string, FloorCtx>();
  for (const floor of floors) {
    const rooms = detectRooms(floor);
    const phys = floor.zones?.length ? detectRooms({ ...floor, zones: [] }) : rooms;
    const gaps = floor.openings.map((o) => gapOf(floor, o)).filter((g): g is Gap => !!g);
    const f2f = floorToFloor(floor);
    const stairs = (floor.stairs ?? []).map((s) => {
      const g = stairGeometry(s, f2f);
      return { outline: g.outline, bottom: sub(g.bottom, mul(g.dir, 350)), top: add(g.top, mul(normalize(g.topDir), 350)), s, g };
    });
    const obst: Obstacle[] = [];
    for (const f of floor.furniture ?? []) {
      const def = furnDef(f.type);
      if (NOT_OBSTACLE.has(f.type) || def?.outdoor || def?.decor || (f.z ?? 0) > 0 || f.h < 30) continue;
      obst.push(obstacle(furnCorners(f), furnName(f), f));
    }
    for (const s of stairs) obst.push(obstacle(s.outline, 'trappan'));
    ctx.set(floor.id, { floor, rooms, phys, gaps, faces: wallFaces(floor), obst, stairs });
  }
  // Trapphål från våningen under är hinder på våningen ovanför
  for (let i = 1; i < floors.length; i++) {
    const below = ctx.get(floors[i - 1].id)!;
    if (floors[i].level !== floors[i - 1].level + 1) continue;
    for (const s of below.stairs) ctx.get(floors[i].id)!.obst.push(obstacle(s.outline, 'trapphålet'));
  }
  const floorAboveOf = (f: Floor) => floors.find((x) => x.level === f.level + 1);

  // --- Rumsnamn
  const nameOf = (r: Room | null) => (r ? r.name : 'ute');
  const zonesIn = (c: FloorCtx, p: Room) => c.rooms.filter((z) => usable(z) && pointInPolygon(z.label, p.outline));
  const physName = (c: FloorCtx, p: Room) => {
    const z = zonesIn(c, p);
    const names = [...new Set((z.length ? z : [p]).map((r) => r.name))];
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} och ${names[names.length - 1]}` : names[0];
  };

  // --- Grafen: vilka rum hänger ihop via dörrar, öppningar, zongränser och trappor
  const UTE = 'UTE';
  const nodeKey = (f: Floor, r: Room | null) => (isOutside(r) ? UTE : `${f.id}:${r!.key}`);
  const edges = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (a === b) return;
    if (!edges.has(a)) edges.set(a, new Set());
    if (!edges.has(b)) edges.set(b, new Set());
    edges.get(a)!.add(b);
    edges.get(b)!.add(a);
  };
  const nodes = new Map<string, { f: Floor; r: Room }>();
  for (const c of ctx.values()) {
    const { floor, rooms } = c;
    for (const r of rooms) if (usable(r)) nodes.set(`${floor.id}:${r.key}`, { f: floor, r });
    for (const g of c.gaps) {
      if (g.o.kind === 'fonster') continue;
      const a = roomAt(rooms, g.pL), b = roomAt(rooms, g.pR);
      if ((!a || !b) && !isOuterKind(g.w.kind)) continue;
      if (a?.type === 'luftrum' || b?.type === 'luftrum') continue;
      link(nodeKey(floor, a), nodeKey(floor, b));
    }
    for (const w of floor.walls.filter((x) => x.kind === 'oppen')) {
      const n = leftNormal(wallDir(w));
      const m = mul(add(w.a, w.b), 0.5);
      link(nodeKey(floor, roomAt(rooms, add(m, mul(n, 300)))), nodeKey(floor, roomAt(rooms, sub(m, mul(n, 300)))));
    }
    for (const r of rooms) {
      if (!r.zoneEdges || !usable(r)) continue;
      r.inner.forEach((a, i) => {
        if (!r.zoneEdges![i]) return;
        const b = r.inner[(i + 1) % r.inner.length];
        const m = mul(add(a, b), 0.5);
        const n = leftNormal(normalize(sub(b, a)));
        for (const s of [1, -1]) {
          const o = roomAt(rooms, add(m, mul(n, 150 * s)));
          if (o && o !== r && usable(o)) link(nodeKey(floor, r), nodeKey(floor, o));
        }
      });
    }
    const up = floorAboveOf(floor);
    if (up) {
      const cu = ctx.get(up.id)!;
      for (const s of c.stairs) {
        const a = roomAt(rooms, s.bottom), b = roomAt(cu.rooms, s.top);
        if (a && b && usable(a) && usable(b)) link(nodeKey(floor, a), nodeKey(up, b));
      }
    }
  }

  /** Går det att nå målet från ute utan att passera genom rummen i `avoid`? */
  const reach = (target: string, avoid: (k: string) => boolean) => {
    const seen = new Set([UTE]);
    const q = [UTE];
    while (q.length) {
      const k = q.shift()!;
      if (k === target) return true;
      if (k !== UTE && avoid(k)) continue;
      for (const n of edges.get(k) ?? []) if (!seen.has(n)) seen.add(n), q.push(n);
    }
    return false;
  };
  const typeOf = (k: string) => nodes.get(k)?.r.type;
  const isPrivate = (k: string) => PRIVATE.includes(typeOf(k)!);

  if (!edges.has(UTE)) {
    add_({ cat: 'vag', level: 'warn', text: 'Huset har ingen ytterdörr – rita en dörr i en yttervägg.' });
  } else {
    const bathOk = [...nodes.keys()].some((k) => ['badrum', 'wc'].includes(typeOf(k)!) && reach(k, (x) => x !== k && isPrivate(x)));
    for (const [k, { f, r }] of nodes) {
      if (r.area < 1.5 && r.type === 'ovrigt') continue;
      if (!reach(k, () => false)) {
        add_({ cat: 'vag', level: 'warn', floorId: f.id, at: r.label, text: `${r.name}${onFloor(f)} går inte att komma in i – ingen dörr eller öppning leder dit.` });
        continue;
      }
      if (reach(k, (x) => x !== k && isPrivate(x))) continue;
      if (r.type === 'kladkammare') continue;
      if ((r.type === 'badrum' || r.type === 'wc') && bathOk) continue;
      // Vilket rum måste man gå genom?
      const via = [...nodes.keys()].find((v) => v !== k && isPrivate(v) && reach(k, (x) => x !== k && isPrivate(x) && x !== v));
      const vn = via ? nodes.get(via)!.r.name : 'ett sovrum';
      const only = r.type === 'badrum' || r.type === 'wc' ? `Enda ${r.type === 'wc' ? 'wc:t' : 'badrummet'}, ${r.name},` : r.name;
      add_({ cat: 'vag', level: 'warn', floorId: f.id, at: r.label, text: `${only}${onFloor(f)} nås bara genom ${vn}.` });
    }
  }

  // --- Passager, dörrar och möbler, ett fysiskt rum i taget
  const anyFurniture = floors.some((f) => (f.furniture ?? []).some((x) => !furnDef(x.type)?.outdoor));
  const turnByRoom = new Map<Room, boolean>(); // fysiskt rum → får en rullstol plats att vända
  for (const c of ctx.values()) {
    const { floor } = c;
    const below = floors.find((x) => x.level === floor.level - 1);
    for (const P of c.phys) {
      if (!usable(P) || P.type === 'garage' || P.area < 2) continue;
      // Dörrar och trappor in i rummet
      const entries: Entry[] = [];
      for (const g of c.gaps) {
        if (g.o.kind === 'fonster') continue;
        for (const [p, q] of [[g.pL, g.pR], [g.pR, g.pL]] as [Point, Point][]) {
          if (!pointInPolygon(p, P.inner)) continue;
          const other = roomAt(c.rooms, q);
          const outer = !other && isOuterKind(g.w.kind);
          const what =
            g.o.kind === 'garageport' ? 'garageporten' : g.o.kind === 'oppning' ? 'öppningen' : g.o.kind === 'skjutdorr' ? 'skjutdörren' : 'dörren';
          entries.push({ p, label: outer ? (g.o.kind === 'dorr' ? 'ytterdörren' : `${what} ut`) : `${what} till ${nameOf(other)}` });
        }
      }
      for (const s of c.stairs) if (pointInPolygon(s.bottom, P.inner)) entries.push({ p: s.bottom, label: 'trappan upp' });
      if (below) for (const s of ctx.get(below.id)!.stairs) if (pointInPolygon(s.top, P.inner)) entries.push({ p: s.top, label: 'trappan ner' });
      if (!entries.length) continue;

      const segs = polySegs(P.inner).flatMap((s) => cutDoorGaps(s, c.gaps));
      const grid = buildGrid(P.inner, segs, c.obst);
      const w = new Float32Array(grid.c);
      // Närmast dörrarna styr dörrens bredd, inte rummet – de rutorna räknas inte som passage
      for (let i = 0; i < w.length; i++) {
        if (w[i] <= 0) continue;
        const p = cellPt(grid, i);
        if (entries.some((e) => dist(e.p, p) < 400)) w[i] = Infinity;
      }
      const seeds = entries.map((e) => {
        const s = seedCell(grid, e.p);
        if (s < 0) {
          const blocker = c.obst.find((o) => dist(e.p, nearestOnPoly(e.p, o.poly)) < 250);
          add_({
            cat: 'passage',
            level: 'warn',
            floorId: floor.id,
            at: e.p,
            text: `${blocker ? cap(blocker.name) : 'Något'} står i vägen för ${e.label} i ${physName(c, P)}.`,
            fix: blocker?.f ? { floorId: floor.id, furn: [blocker.f.id] } : undefined,
          });
        }
        return s;
      });
      let turn = false;
      const found: PlanIssue[] = [];
      seeds.forEach((s, i) => {
        if (s < 0) return;
        const { best, parent } = widest(grid, w, s);
        for (let i2 = 0; i2 < best.length; i2++) if (best[i2] >= PLAN_RULES.wheel / 2 && grid.c[i2] >= PLAN_RULES.turn / 2) turn = true;
        seeds.forEach((t, j) => {
          if (j <= i || t < 0) return;
          const a = entries[i], b = entries[j];
          if (a.label === b.label && dist(a.p, b.p) < 1500) return;
          if (best[t] <= 0) {
            add_({
              cat: 'passage',
              level: 'warn',
              floorId: floor.id,
              at: mul(add(a.p, b.p), 0.5),
              text: `I ${physName(c, P)} går det inte att ta sig från ${a.label} till ${b.label} – möbler står i vägen.`,
              fix: { floorId: floor.id, furn: furnNear(c.obst, mul(add(a.p, b.p), 0.5), 1500) },
            });
            return;
          }
          if (best[t] === Infinity || best[t] >= PLAN_RULES.wheel / 2) return;
          // Smalaste stället på vägen
          let k = t, mi = t, mv = Infinity;
          while (k >= 0) {
            if (w[k] < mv) (mv = w[k]), (mi = k);
            k = parent[k];
          }
          const at = cellPt(grid, mi);
          const width = exactWidth(grid.segs, at, mv);
          const tight = width < PLAN_RULES.tight;
          found.push({
            key: '',
            cat: 'passage',
            level: tight ? 'warn' : 'info',
            floorId: floor.id,
            at,
            width,
            fix: { floorId: floor.id, furn: furnNear(c.obst, at, width / 2 + 150) },
            text: tight
              ? `Trångt i ${physName(c, P)}: bara ${cm(width)} fri bredd mellan ${a.label} och ${b.label}.`
              : `Smalt i ${physName(c, P)}: ${cm(width)} mellan ${a.label} och ${b.label}. En rullstol eller rollator behöver minst 80 cm.`,
          });
        });
      });
      // Samma smala ställe hittas ofta för flera dörrpar – behåll det smalaste
      for (const f of found.sort((x, y) => x.width! - y.width!))
        if (!issues.some((x) => x.cat === 'passage' && x.floorId === f.floorId && x.at && dist(x.at, f.at!) < 400)) add_(f);
      turnByRoom.set(P, turn);
    }

    // Dörrar som slår i något
    const doors = c.gaps.filter((g) => g.o.kind === 'dorr');
    const sectors = doors.map((g) => doorSector(g));
    doors.forEach((g, i) => {
      const s = sectors[i];
      const a = roomAt(c.rooms, g.pL), b = roomAt(c.rooms, g.pR);
      const to = isOutside(a) || isOutside(b) ? 'Ytterdörren' : `Dörren mellan ${nameOf(a)} och ${nameOf(b)}`;
      for (const o of c.obst) {
        const p = s.pts.find((q) => q.x >= o.minX && q.x <= o.maxX && q.y >= o.minY && q.y <= o.maxY && pointInPolygon(q, o.poly));
        if (p) {
          add_({ cat: 'dorr', level: 'warn', floorId: floor.id, at: p, text: `${to}${onFloor(floor)} slår i ${o.name} när den öppnas.`, fix: { floorId: floor.id, furn: o.f ? [o.f.id] : [], door: [g.o.id] } });
          break;
        }
      }
      const wallHit = s.pts.find((q) => c.faces.length && insideWall(floor, q, g.w));
      if (wallHit) add_({ cat: 'dorr', level: 'warn', floorId: floor.id, at: wallHit, text: `${to}${onFloor(floor)} slår i en vägg och går inte att öppna helt.`, fix: { floorId: floor.id, door: [g.o.id] } });
      doors.forEach((g2, j) => {
        if (j <= i) return;
        const p = s.pts.find((q) => inSector(q, sectors[j]));
        if (!p) return;
        const a2 = roomAt(c.rooms, g2.pL), b2 = roomAt(c.rooms, g2.pR);
        const to2 = isOutside(a2) || isOutside(b2) ? 'ytterdörren' : `dörren mellan ${nameOf(a2)} och ${nameOf(b2)}`;
        add_({ cat: 'dorr', level: 'info', floorId: floor.id, at: p, text: `${to}${onFloor(floor)} och ${to2} slår i varandra om båda står öppna.`, fix: { floorId: floor.id, door: [g.o.id, g2.o.id] } });
      });
    });

    // Plats framför möblerna
    for (const f of floor.furniture ?? []) {
      const grp = frontGroup(f.type);
      if (!grp) continue;
      const need = FRONT_NEED[grp];
      const others = [...c.faces, ...c.obst.filter((o) => o.f !== f).flatMap((o) => polySegs(o.poly))];
      const wallsOnly = c.faces;
      const sides: { dir: Point; face: number; along: number }[] =
        grp === 'sang'
          ? [
              { dir: toPlanDir(f, { x: 1, y: 0 }), face: f.w / 2, along: f.d },
              { dir: toPlanDir(f, { x: -1, y: 0 }), face: f.w / 2, along: f.d },
            ]
          : [{ dir: toPlanDir(f, { x: 0, y: 1 }), face: f.d / 2, along: f.w }];
      for (const sd of sides) {
        const perp = { x: -sd.dir.y, y: sd.dir.x };
        const origins = [-1 / 3, 0, 1 / 3].map((t) => add(add(f.center, mul(sd.dir, sd.face + 1)), mul(perp, t * sd.along)));
        // Står sidan mot en vägg (sängens ena långsida) räknas den inte
        if (grp === 'sang' && Math.min(...origins.map((o) => Math.min(...wallsOnly.map((s) => rayHit(o, sd.dir, s))))) < 150) continue;
        if (origins.some((o) => c.obst.some((ob) => ob.f !== f && pointInPolygon(o, ob.poly)))) continue;
        const hits = origins.map((o) => Math.min(...others.map((s) => rayHit(o, sd.dir, s)))).sort((x, y) => x - y);
        const free = hits[1];
        if (!isFinite(free) || free >= need.info) continue;
        const what = need.what || furnName(f);
        const warn = free < need.warn;
        const room = roomAt(c.rooms, f.center);
        add_({
          cat: 'mobler',
          level: warn ? 'warn' : 'info',
          floorId: floor.id,
          at: add(origins[1], mul(sd.dir, free / 2)),
          width: free,
          fix: {
            floorId: floor.id,
            furn: [
              f.id,
              ...c.obst
                .filter((ob) => ob.f && ob.f !== f && polySegs(ob.poly).some((sg) => origins.some((o) => rayHit(o, sd.dir, sg) < free + 5)))
                .map((ob) => ob.f!.id),
            ],
          },
          text: `${cap(what)}${room ? ` i ${room.name}` : ''}: bara ${cm(free)} fritt ${grp === 'sang' ? 'vid sidan' : 'framför'}. ${
            grp === 'kok' ? 'Tumregel 1,2 m mellan bänkar, minst 1 m.' : grp === 'sang' ? 'Tumregel minst 60 cm vid sängens långsida.' : grp === 'bad' ? 'Tumregel minst 70 cm fritt framför.' : 'Tumregel minst 70 cm för att stå och öppna luckor.'
          }`,
        });
      }
    }

    // Dagsljus och fönster att ta sig ut genom
    for (const P of c.phys) {
      if (!usable(P)) continue;
      const zones = zonesIn(c, P);
      // Rum av typen Övrigt som fått ett namn räknas som vistelserum om de är stora nog
      const living = (zones.length ? zones : [P]).filter((z) => LIVING.includes(z.type) || (z.type === 'ovrigt' && !!z.tag && z.area >= 7));
      if (!living.length) continue;
      const wins = c.gaps.filter((g) => [g.pL, g.pR].some((p) => pointInPolygon(p, P.inner)) && (g.o.kind === 'fonster' || g.o.kind === 'skjutdorr'));
      const roofWins = builtRoofWindows(house).filter((w) => w.floor.id === floor.id && pointInPolygon(w.rw.at, P.inner));
      const glass = wins.reduce((s, g) => s + glassArea(g.o), 0) + roofWins.reduce((s, w) => s + roofGlass(w.rw), 0);
      // Ett topphängt takfönster går att ta sig ut genom om det är stort nog och sitter lågt
      const roofOut = roofWins.some((w) => w.rw.opens === 'topp' && w.rw.width >= 640 && w.rw.length >= 740 && w.low <= 1200);
      const area = zones.length ? living.reduce((s, z) => s + z.area, 0) : P.area;
      const name = physName(c, P);
      if (glass <= 0) add_({ cat: 'ljus', level: 'warn', floorId: floor.id, at: P.label, text: `${name}${onFloor(floor)} har inget fönster.` });
      else if (glass / area < PLAN_RULES.glass)
        add_({
          cat: 'ljus',
          level: 'warn',
          floorId: floor.id,
          at: P.label,
          text: `${name}${onFloor(floor)} kan bli mörkt: ca ${m2(glass)} m² fönsterglas på ${m2(area)} m² golv (${Math.round((glass / area) * 100)} %). Boverket anger minst 10 %.`,
        });
      for (const z of living.filter((x) => x.type === 'sovrum')) {
        const doorsOut = c.gaps.some((g) => g.o.kind !== 'fonster' && isOuterKind(g.w.kind) && [g.pL, g.pR].some((p) => pointInPolygon(p, P.inner)));
        if (glass > 0 && !doorsOut && !roofOut && !wins.some((g) => escapeOk(g.o)))
          add_({
            cat: 'brand',
            level: 'info',
            floorId: floor.id,
            at: z.label,
            text: `${z.name}${onFloor(floor)}: inget fönster är stort nog att ta sig ut genom vid brand. Boverkets råd: fri öppning minst 50 × 60 cm (tillsammans minst 1,5 m) och underkant högst 1,2 m över golvet – t.ex. ett sidohängt fönster utan mittpost.`,
          });
      }
    }

    // Ljud: sovrum vägg i vägg med eller under bullriga rum
    for (const z of c.rooms.filter((r) => r.type === 'sovrum')) {
      const near = new Set<Room>();
      z.inner.forEach((a, i) => {
        const b = z.inner[(i + 1) % z.inner.length];
        const L = dist(a, b);
        const d = normalize(sub(b, a));
        let n = leftNormal(d);
        const m = mul(add(a, b), 0.5);
        if (pointInPolygon(add(m, mul(n, 50)), z.inner)) n = mul(n, -1);
        for (let t = 150; t < L - 150; t += 300) {
          const o = roomAt(c.rooms, add(add(a, mul(d, t)), mul(n, 350)));
          if (o && o !== z && NOISY[o.type]) near.add(o);
        }
      });
      for (const o of near)
        add_({
          cat: 'ljud',
          level: 'info',
          floorId: floor.id,
          at: z.label,
          text: `${z.name}${onFloor(floor)} ligger vägg i vägg med ${NOISY[o.type]}. ${
            o.type === 'tvatt' ? 'Tvättmaskin och torktumlare hörs genom en vanlig innervägg' : o.type === 'teknik' ? 'Värmepump och ventilation kan höras' : 'Bilar och portar hörs'
          } – välj en ljudisolerad vägg eller byt plats.`,
        });
      const up = floorAboveOf(floor);
      if (up)
        for (const o of ctx.get(up.id)!.rooms.filter((r) => r.type === 'tvatt' || r.type === 'teknik'))
          if (o.inner.some((p) => pointInPolygon(p, z.inner)) || pointInPolygon(o.label, z.inner))
            add_({
              cat: 'ljud',
              level: 'info',
              floorId: floor.id,
              at: z.label,
              text: `${cap(NOISY[o.type]!)} på ${up.name.toLowerCase()} ligger ovanför ${z.name}. Stomljud från maskinerna hörs genom bjälklaget – ställ dem på ljuddämpande underlag eller flytta rummet.`,
            });
    }
  }

  // --- Trappor (tumregler och Boverkets råd i BBR 8:232)
  for (const floor of floors) {
    const c = ctx.get(floor.id)!;
    const above = floorAboveOf(floor);
    const ca = above ? ctx.get(above.id) : undefined;
    for (const st of c.stairs) {
      const { s, g } = st;
      const spiral = isSpiral(s);
      const T = `${spiral ? 'Spiraltrappan' : 'Trappan'}${onFloor(floor)}`;
      const t_ = T.charAt(0).toLowerCase() + T.slice(1);
      const at = g.path[Math.floor(g.path.length / 2)];
      const note = (level: 'warn' | 'info', text: string, p: Point = at, fid = floor.id, width?: number, fix?: PlanFix) =>
        add_({ cat: 'trappa', level, floorId: fid, at: p, text, width, fix });
      // Steghöjd och stegdjup
      const [lo, hi] = STAIR_RULES.stepRule;
      if (g.rise > STAIR_RULES.maxRise + 0.5)
        note('warn', `${T} har ${Math.round(g.rise)} mm steghöjd. Högre än ca ${STAIR_RULES.maxRise} mm blir brant och tröttsamt.`);
      if (g.going < 250 - 0.5)
        note('warn', `${T} har ${Math.round(g.going)} mm stegdjup${spiral ? ' i gånglinjen' : ''}. Boverket räknar med minst ca 250 mm inomhus, annars får foten inte plats.`);
      else if (g.stepRule < lo - 0.5)
        note('warn', `${T} blir brant: 2 × steghöjd + stegdjup är ${Math.round(g.stepRule)} mm (bekvämt är ${lo}–${hi} mm). ${spiral ? 'Välj mer vridning eller större diameter.' : 'Gör trappan längre.'}`);
      else if (g.stepRule > hi + 20)
        note('info', `${T} blir flack: 2 × steghöjd + stegdjup är ${Math.round(g.stepRule)} mm (bekvämt är ${lo}–${hi} mm). Stegen blir ojämna att gå i.`);
      // Bredd
      if (spiral) {
        if (s.width < 1400) note('info', `${T} är ${cm(s.width)} i diameter. Under ca 140 cm blir den trång att gå i och svår att bära saker i.`);
        const hr = spiralHeadroom(s, g);
        if (hr != null && hr < 2000) note('warn', `${T} ger bara ${cm(hr)} fri höjd där man går under varvet ovanför (minst 2,0 m). Välj mindre vridning.`);
        const bedrooms = ca?.rooms.some((r) => r.type === 'sovrum');
        const other = c.stairs.some((x) => x !== st && !isSpiral(x.s));
        if (bedrooms && !other)
          note('info', `${T} är enda vägen upp till sovrummen på ${above!.name.toLowerCase()}. Sängar, garderober och tvättkorgar är svåra att bära i en spiraltrappa – kontrollera att möblerna går att få upp.`);
      } else if (s.width < 800) note('warn', `${T} är ${cm(s.width)} bred. Under ca 80 cm blir den trång och det är svårt att bära upp möbler.`, at, floor.id, s.width);
      else if (s.width < 900) note('info', `${T} är ${cm(s.width)} bred. 90 cm eller mer gör det lättare att mötas och att bära möbler.`, at, floor.id, s.width);
      // Öppna steg där barn kan klättra eller fastna
      if (stairBuild(s) !== 'massiv' && !s.risers) {
        const open = g.rise - treadT(s);
        if (open > 100) note('info', `${T} har öppna steg med ${cm(open)} mellan stegen. Där barn kan vistas bör öppningarna vara högst 10 cm – välj sättsteg eller en list.`);
      }
      // Fri yta framför nedersta och översta steget
      const free = (fc: FloorCtx, p0: Point, d: Point, own: Point[]) => {
        const n = { x: -d.y, y: d.x };
        const half = spiral ? 0 : Math.max(0, s.width / 2 - 150);
        const segs = [...fc.faces, ...fc.obst.filter((o) => o.poly !== own).flatMap((o) => polySegs(o.poly))];
        let best = Infinity;
        let what = '';
        const furn: string[] = [];
        for (const off of half ? [-half, 0, half] : [0]) {
          const o = add(p0, mul(n, off));
          for (const sg of segs) {
            const t = rayHit(o, d, sg);
            if (t < best) best = t;
          }
          for (const ob of fc.obst) {
            if (ob.poly === own) continue;
            if (polySegs(ob.poly).some((sg) => rayHit(o, d, sg) <= best + 1)) {
              what = ob.name;
              if (ob.f && !furn.includes(ob.f.id)) furn.push(ob.f.id);
            }
          }
        }
        let doorId = '';
        const doorAt = (() => {
          for (const gp of fc.gaps.filter((x) => x.o.kind === 'dorr')) {
            const sec = doorSector(gp);
            for (let t = 100; t <= 800; t += 100) {
              const p = add(p0, mul(d, t));
              if (inSector(p, sec)) {
                doorId = gp.o.id;
                return p;
              }
            }
          }
          return null;
        })();
        return { best, what, doorAt, doorId, furn };
      };
      const d0 = normalize(sub(g.path[0], g.path[1]));
      const lo0 = free(c, g.path[0], d0, g.outline);
      if (lo0.best < 800)
        note('warn', `Framför nedersta steget i ${t_} är det bara ${cm(lo0.best)} till ${lo0.what && lo0.best < Infinity ? lo0.what : 'väggen'}. Det behövs minst ca 80 cm fritt, gärna en trappbredd.`, add(g.path[0], mul(d0, Math.min(lo0.best, 800) / 2)), floor.id, lo0.best, lo0.furn.length ? { floorId: floor.id, furn: lo0.furn } : undefined);
      if (lo0.doorAt) note('warn', `En dörr slår upp framför nedersta steget i ${t_}.`, lo0.doorAt, floor.id, undefined, { floorId: floor.id, door: [lo0.doorId] });
      if (ca) {
        const last = g.path.length - 1;
        const d1 = normalize(sub(g.path[last], g.path[last - 1]));
        const up = free(ca, g.path[last], d1, g.outline);
        const UP = `Där ${t_} kommer upp på ${above!.name.toLowerCase()}`;
        if (up.best < 800)
          note('warn', `${UP} är det bara ${cm(up.best)} till ${up.what || 'väggen'}. Det behövs minst ca 80 cm fritt.`, add(g.path[last], mul(d1, Math.min(up.best, 800) / 2)), above!.id, up.best, up.furn.length ? { floorId: above!.id, furn: up.furn } : undefined);
        if (up.doorAt) note('warn', `${UP} slår en dörr upp precis vid översta steget – risk att ramla.`, up.doorAt, above!.id, undefined, { floorId: above!.id, door: [up.doorId] });
        // (Väggar ovanför trappan får automatiskt en öppning, se stairpass.ts – takhöjden blir alltid minst 2,1 m)
      }
    }
  }

  // --- Förvaring
  const all = floors.flatMap((f) => ctx.get(f.id)!.rooms.map((r) => ({ f, r })));
  if (!anyFurniture) {
    add_({ cat: 'forvaring', level: 'info', text: 'Möblera huset (sängar, garderober, kök …) så kan förvaring och plats framför möblerna också kontrolleras.' });
  } else {
    for (const { f, r } of all.filter((x) => x.r.type === 'sovrum')) {
      const wardrobe = (f.furniture ?? []).filter((x) => x.type === 'garderob' && pointInPolygon(x.center, r.inner)).reduce((s, x) => s + x.w, 0);
      const closet = [...(edges.get(`${f.id}:${r.key}`) ?? [])].some((k) => typeOf(k) === 'kladkammare');
      if (!wardrobe && !closet)
        add_({ cat: 'forvaring', level: 'info', floorId: f.id, at: r.label, text: `${r.name}${onFloor(f)} har ingen garderob. Tumregel: minst 1 m garderob per person som sover där.` });
      else if (!closet && r.area >= 12 && wardrobe < 1500)
        add_({ cat: 'forvaring', level: 'info', floorId: f.id, at: r.label, text: `${r.name}${onFloor(f)} har ${cm(wardrobe)} garderob. För två personer brukar man vilja ha minst 1,8 m.` });
    }
    const entryHalls = [...(edges.get(UTE) ?? [])].map((k) => nodes.get(k)).filter((x) => x && x.r.type === 'hall') as { f: Floor; r: Room }[];
    if (entryHalls.length) {
      const ok = entryHalls.some(
        ({ f, r }) =>
          (f.furniture ?? []).some((x) => x.type === 'garderob' && pointInPolygon(x.center, r.inner)) ||
          [...(edges.get(`${f.id}:${r.key}`) ?? [])].some((k) => typeOf(k) === 'kladkammare' || typeOf(k) === 'forrad'),
      );
      if (!ok) {
        const h = entryHalls[0];
        add_({ cat: 'forvaring', level: 'info', floorId: h.f.id, at: h.r.label, text: `Ingen garderob eller klädkammare vid entrén (${h.r.name}) – var ska ytterkläder och skor få plats?` });
      }
    }
  }
  if (!all.some((x) => ['forrad', 'kladkammare', 'garage', 'teknik'].includes(x.r.type)))
    add_({ cat: 'forvaring', level: 'info', text: 'Huset har inget förråd, ingen klädkammare och inget garage. Städskåp, säsongskläder och verktyg behöver också plats.' });

  // --- Wc nära sovrummen
  for (const f of floors) {
    const rs = ctx.get(f.id)!.rooms;
    if (rs.some((r) => r.type === 'sovrum') && !rs.some((r) => r.type === 'wc' || r.type === 'badrum'))
      add_({ cat: 'tillganglighet', level: 'info', floorId: f.id, text: `Det finns sovrum men inget wc eller badrum på ${f.name.toLowerCase()}.` });
  }

  // --- Tillgänglighet på entréplanet (BBR 3:1): vändyta Ø 1,3 m och dörrar för rullstol
  const entry = floors.find((f) => f.level === 0) ?? floors[0];
  const ec = ctx.get(entry.id)!;
  const physOf = (z: Room) => ec.phys.find((p) => pointInPolygon(z.label, p.outline));
  const turnIn = (z: Room) => {
    const p = physOf(z);
    return p ? turnByRoom.get(p) : undefined;
  };
  const wideDoor = (z: Room) => {
    if (z.zoneEdges?.some(Boolean)) return true;
    return ec.gaps.some(
      (g) => g.o.kind !== 'fonster' && [g.pL, g.pR].some((p) => roomAt(ec.rooms, p) === z) && g.o.width >= (g.o.kind === 'dorr' ? PLAN_RULES.door : PLAN_RULES.wheel),
    );
  };
  const need: { types: RoomType[]; one: string; any: boolean }[] = [
    { types: ['kok'], one: 'köket', any: false },
    { types: ['vardagsrum'], one: 'vardagsrummet', any: false },
    { types: ['sovrum'], one: 'något sovrum', any: true },
    { types: ['badrum', 'wc'], one: 'något badrum eller wc', any: true },
  ];
  const er = ec.rooms.filter(usable);
  const anyIn = (types: RoomType[]) => all.some((x) => types.includes(x.r.type));
  for (const n of need) {
    const rs = er.filter((r) => n.types.includes(r.type));
    if (!rs.length) {
      if (anyIn(n.types) && n.any)
        add_({
          cat: 'tillganglighet',
          level: 'info',
          floorId: entry.id,
          text: `Det finns ${n.one.replace('något', 'inget')} på ${entry.name.toLowerCase()}. Den som inte kan gå i trappor behöver ${n.one.replace('något', 'ett')} där.`,
        });
      continue;
    }
    const check = n.any ? [rs.find((r) => turnIn(r) !== false) ?? rs[0]] : rs;
    for (const r of check) {
      if (turnIn(r) === false)
        add_({ cat: 'tillganglighet', level: 'info', floorId: entry.id, at: r.label, text: `${n.any ? r.name : cap(n.one)}: ingen fri yta att vända en rullstol på (Ø 1,3 m).` });
      if (!wideDoor(r))
        add_({
          cat: 'tillganglighet',
          level: 'info',
          floorId: entry.id,
          at: r.label,
          text: `${n.any ? r.name : cap(n.one)}: ingen dörr dit är bred nog för rullstol. En dörr på 90 cm (9M) ger ca 80 cm fri passage.`,
        });
    }
  }
  const front = ec.gaps.filter((g) => g.o.kind === 'dorr' && isOuterKind(g.w.kind));
  if (front.length && !front.some((g) => g.o.width >= 1000))
    add_({
      cat: 'tillganglighet',
      level: 'info',
      floorId: entry.id,
      at: front[0].c,
      text: 'Ytterdörren är smalare än 100 cm (10M). Det brukar rekommenderas för entrén, så att rullstol och barnvagn kommer in.',
    });

  const order = (i: PlanIssue) => PLAN_CATS.findIndex((c) => c.id === i.cat) * 2 + (i.level === 'warn' ? 0 : 1);
  return issues.sort((a, b) => order(a) - order(b));
}

// ---------------------------------------------------------------- små hjälpare

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function toPlanDir(f: Furniture, v: Point): Point {
  const o = toPlan({ center: { x: 0, y: 0 }, rotation: f.rotation }, v);
  return normalize(o);
}

function nearestOnPoly(p: Point, poly: Point[]): Point {
  let best = poly[0], bd = Infinity;
  for (const s of polySegs(poly)) {
    const pr = projectOnSegment(p, s.a, s.b);
    if (pr.dist < bd) (bd = pr.dist), (best = pr.point);
  }
  return pointInPolygon(p, poly) ? p : best;
}

/**
 * Rutnätet ger bredden på ±5 cm. Mät exakt: från närmaste kant genom punkten tvärs över till nästa kant.
 */
function exactWidth(segs: Seg[], p: Point, c: number): number {
  let q = p, bd = Infinity;
  for (const s of segs) {
    const pr = projectOnSegment(p, s.a, s.b);
    if (pr.dist < bd) (bd = pr.dist), (q = pr.point);
  }
  if (bd < 1) return c * 2;
  const d = normalize(sub(p, q));
  const o = add(q, mul(d, 2));
  let t = Infinity;
  for (const s of segs) t = Math.min(t, rayHit(o, d, s));
  return isFinite(t) && t < c * 2 + CELL * 2 ? t + 2 : c * 2;
}

/** Tar bort de bitar av en rumskant där en dörr eller öppning sitter */
function cutDoorGaps(s: Seg, gaps: Gap[]): Seg[] {
  const L = dist(s.a, s.b);
  if (L < 1) return [];
  const d = normalize(sub(s.b, s.a));
  const cuts: [number, number][] = [];
  for (const g of gaps) {
    if (g.o.kind === 'fonster') continue;
    if (Math.abs(cross(d, g.dir)) > 0.05) continue;
    const pr = projectOnSegment(g.c, s.a, s.b);
    if (pr.dist > Math.max(g.halves.left, g.halves.right) + 60) continue;
    const t = dot(sub(g.c, s.a), d);
    cuts.push([t - g.o.width / 2, t + g.o.width / 2]);
  }
  if (!cuts.length) return [s];
  cuts.sort((x, y) => x[0] - y[0]);
  const out: Seg[] = [];
  let t = 0;
  for (const [c0, c1] of cuts) {
    if (c0 > t) out.push({ a: add(s.a, mul(d, t)), b: add(s.a, mul(d, Math.min(c0, L))) });
    t = Math.max(t, c1);
  }
  if (t < L) out.push({ a: add(s.a, mul(d, t)), b: s.b });
  return out.filter((x) => dist(x.a, x.b) > 1);
}

interface Sector {
  h: Point;
  u: Point;
  v: Point;
  r: number;
  pts: Point[];
  /** Pardörr: det andra bladets gångjärn och riktning */
  h2?: Point;
  u2?: Point;
}

/** Dörrbladets svep: kvartscirkel från gångjärnet, punkter att testa mot möbler och väggar */
function doorSector(g: Gap): Sector {
  const { o, dir, n, halves } = g;
  const u = mul(dir, o.hingeAtStart ? 1 : -1); // från gångjärnet mot andra karmsidan
  const v = mul(n, o.swing); // åt det håll dörren slår upp
  const face = o.swing === 1 ? halves.left : halves.right;
  const h = add(add(g.c, mul(u, -o.width / 2 + 40)), mul(v, face));
  const two = o.leaves === 2;
  // Pardörr: två blad, vart och ett halva bredden, från var sin karmsida
  const r = two ? o.width / 2 - 50 : o.width - 80;
  const leaves: [Point, Point][] = [[h, u]];
  if (two) leaves.push([add(add(g.c, mul(u, o.width / 2 - 40)), mul(v, face)), mul(u, -1)]);
  const pts: Point[] = [];
  for (const [hh, uu] of leaves)
    for (let rr = 150; rr <= r; rr += 100)
      for (let a = 0; a <= 80; a += 10) {
        const t = (a * Math.PI) / 180;
        pts.push(add(hh, add(mul(uu, Math.cos(t) * rr), mul(v, Math.sin(t) * rr + 20))));
      }
  return two ? { h, u, v, r, pts, h2: leaves[1][0], u2: leaves[1][1] } : { h, u, v, r, pts };
}

function inSector(p: Point, s: Sector) {
  const d = sub(p, s.h);
  if (dot(d, s.u) >= 0 && dot(d, s.v) >= 0 && Math.hypot(d.x, d.y) <= s.r) return true;
  if (!s.h2 || !s.u2) return false;
  const d2 = sub(p, s.h2);
  return dot(d2, s.u2) >= 0 && dot(d2, s.v) >= 0 && Math.hypot(d2.x, d2.y) <= s.r;
}

/** Ligger punkten inne i någon vägg (utom dörrens egen)? */
function insideWall(floor: Floor, p: Point, own: Wall): boolean {
  for (const w of floor.walls) {
    if (w.id === own.id || w.kind === 'oppen') continue;
    const pr = projectOnSegment(p, w.a, w.b);
    if (pr.t <= 0 || pr.t >= 1) continue;
    const h = wallHalves(floor, w);
    const side = cross(sub(w.b, w.a), sub(p, w.a)) / Math.max(1, dist(w.a, w.b));
    // Tunnaste halvan räknas, så att en punkt precis vid väggytan inte ger falskt larm
    if (Math.abs(side) < Math.min(h.left, h.right) - 5) return true;
  }
  return false;
}

/** Rumstypens namn (används i texter) */
export const typeLabel = (t: RoomType) => roomTypeInfo(t).label;
