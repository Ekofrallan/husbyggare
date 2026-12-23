// Rundturen: räknar fram kamerans väg genom huset. Allt i mm och sekunder, inget sparas i huset.
//
// 1. Varje våning blir ett rutnät. Väggarna är samma som i gå-läget, möbler går det att gå förbi men helst inte igenom.
// 2. I varje valt rum söks platsen där man ser mest av rummet.
// 3. Rummen läggs i en ordning som ger kort väg, en våning i taget, med trapporna emellan.
// 4. Vägen mjukas upp och blir en lista med kameralägen, ett per bildruta.
import { furnCorners, furnDef } from '../model/furniture';
import { cross, dist, leftNormal, pointInPolygon, projectOnSegment, segmentIntersection, sub } from '../model/geometry';
import { floorElevations, floorToFloor, sortedFloors, stairGeometry } from '../model/levels';
import { MaxHeap, NOT_OBSTACLE } from '../model/plancheck';
import { buildingFootprint, detectRooms, type Room } from '../model/rooms';
import type { Floor, House, Opening, Point, RoomType } from '../model/types';
import { shiftedWall } from '../model/wallshift';
import { isPassable } from '../model/walkstart';
import { bounds } from './build';
import { floorAtHeight, groundAt, isBlocked, walkWorld, type WalkWorld } from './Walk';

export const FPS = 30;
const EYE = 1600;
const CELL = 75;
/** Så nära en vägg får kameran komma */
const NEAR = 250;
/** Så långt räknas avståndet till väggar och möbler */
const FAR = 900;

export interface TourRoom {
  id: string;
  floorId: string;
  floorName: string;
  name: string;
  /** Förvalt i dialogen */
  pick: boolean;
}

export interface TourFrame {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  fov: number;
  /** 0 = svart bild, 1 = full bild */
  fade: number;
  label: string;
}

export interface Tour {
  frames: TourFrame[];
  /** Dörrar som ska stå öppna */
  open: Set<string>;
  /** Rum som det inte gick att ta sig till */
  missed: string[];
}

export interface TourOptions {
  rooms: string[];
  /** Börja med ett varv runt huset */
  orbit: boolean;
  /** mm/s */
  speed: number;
}

const SKIP: RoomType[] = ['luftrum', 'ute', 'carport'];
const MINOR: RoomType[] = ['garage', 'forrad', 'teknik', 'kladkammare', 'hall'];

/** Rummen man kan välja att stanna i */
export function tourRooms(house: House): TourRoom[] {
  return sortedFloors(house).flatMap((f) =>
    detectRooms(f)
      .filter((r) => !SKIP.includes(r.type))
      .map((r) => ({ id: `${f.id}:${r.key}`, floorId: f.id, floorName: f.name, name: r.name, pick: !MINOR.includes(r.type) })),
  );
}

interface Seg {
  a: Point;
  b: Point;
  half: number;
}

/** Den fasta halvan av ett skjutparti: [start, slut] längs väggen. Resten står öppet. */
export const slideFixed = (o: Opening): [number, number] => (o.hingeAtStart ? [o.offset - o.width / 2, o.offset] : [o.offset, o.offset + o.width / 2]);
const isGlassSlide = (o: Opening) => o.kind === 'skjutdorr' && (o.model ?? 'glas') === 'glas';

const crosses = (p: Point, q: Point, s: Seg) => {
  const x = segmentIntersection(p, q, s.a, s.b);
  return !!x && x.t >= 0 && x.t <= 1 && x.u >= 0 && x.u <= 1;
};

/** Dörrbladen som de står när de är öppna */
function leaves(floor: Floor): Seg[] {
  return floor.openings.flatMap((o) => {
    const w0 = o.kind === 'dorr' && floor.walls.find((w) => w.id === o.wallId);
    if (!w0) return [];
    const w = shiftedWall(floor, w0);
    const L = dist(w.a, w.b) || 1;
    const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
    const n = leftNormal(u);
    const r = (o.width / (o.leaves === 2 ? 2 : 1)) * o.swing;
    const ends = o.leaves === 2 ? [-1, 1] : [o.hingeAtStart ? -1 : 1];
    return ends.map((e) => {
      const s = o.offset + (e * o.width) / 2;
      const a = { x: w.a.x + u.x * s, y: w.a.y + u.y * s };
      return { a, b: { x: a.x + n.x * r, y: a.y + n.y * r }, half: 20 };
    });
  });
}

/** En våning som rutnät */
class Grid {
  nx: number;
  ny: number;
  x0: number;
  y0: number;
  wall: Float32Array;
  furn: Float32Array;
  floor: Floor;
  e: number;
  constructor(house: House, world: WalkWorld, floor: Floor, e: number, step: number) {
    this.floor = floor;
    this.e = e;
    const pts = [...house.floors.flatMap((f) => f.walls.flatMap((w) => [w.a, w.b])), world.start.p];
    const M = 3000;
    this.x0 = Math.min(...pts.map((p) => p.x)) - M;
    this.y0 = Math.min(...pts.map((p) => p.y)) - M;
    this.nx = Math.ceil((Math.max(...pts.map((p) => p.x)) + M - this.x0) / CELL);
    this.ny = Math.ceil((Math.max(...pts.map((p) => p.y)) + M - this.y0) / CELL);
    this.wall = new Float32Array(this.nx * this.ny).fill(FAR);
    this.furn = new Float32Array(this.nx * this.ny).fill(FAR);
    this.segs = world.segs.filter((s) => e >= s.z0 - 400 && e < s.z1);
    for (const s of this.segs) this.stamp(this.wall, s);
    // Skjutpartiets fasta halva är i vägen
    for (const o of floor.openings.filter((o) => isGlassSlide(o))) {
      const w0 = floor.walls.find((w) => w.id === o.wallId);
      if (!w0) continue;
      const w = shiftedWall(floor, w0);
      const L = dist(w.a, w.b) || 1;
      const at = (s: number) => ({ x: w.a.x + ((w.b.x - w.a.x) * s) / L, y: w.a.y + ((w.b.y - w.a.y) * s) / L });
      const [s0, s1] = slideFixed(o);
      this.stamp(this.wall, { a: at(s0), b: at(s1), half: 0 }, 100);
    }
    for (const f of floor.furniture ?? []) {
      const def = furnDef(f.type);
      const z = f.z ?? 0;
      if (def?.decor || z > 1900 || z + f.h < 60 || f.type === 'matta') continue;
      const c = furnCorners(f);
      // Stolar går att gå nära, resten vill man ha lite luft till
      const loose = NOT_OBSTACLE.has(f.type) ? 150 : 0;
      c.forEach((a, i) => this.stamp(this.furn, { a, b: c[(i + 1) % 4], half: -loose }));
      this.each(c, 0, (k, p) => pointInPolygon(p, c) && (this.furn[k] = -1));
    }
    for (const s of leaves(floor)) this.stamp(this.furn, s);
    // Rutor utan golv, inne i en trappa eller en annan nivå
    for (let k = 0; k < this.wall.length; k++) {
      if (this.wall[k] < NEAR) continue;
      const p = this.at(k);
      const g = groundAt(world, p, e);
      if (g === null || Math.abs(g - e) > step || isBlocked(world, p, e)) this.wall[k] = -1;
    }
  }
  at(k: number): Point {
    return { x: this.x0 + ((k % this.nx) + 0.5) * CELL, y: this.y0 + (Math.floor(k / this.nx) + 0.5) * CELL };
  }
  idx(p: Point) {
    const x = Math.floor((p.x - this.x0) / CELL);
    const y = Math.floor((p.y - this.y0) / CELL);
    return x < 0 || y < 0 || x >= this.nx || y >= this.ny ? -1 : y * this.nx + x;
  }
  free(k: number) {
    return k >= 0 && this.wall[k] >= NEAR;
  }
  /** Rutorna runt några punkter, med marginal */
  each(c: Point[], m: number, fn: (k: number, p: Point) => void) {
    const cl = (v: number, n: number) => Math.max(0, Math.min(n - 1, v));
    const gx0 = cl(Math.floor((Math.min(...c.map((p) => p.x)) - m - this.x0) / CELL), this.nx);
    const gx1 = cl(Math.ceil((Math.max(...c.map((p) => p.x)) + m - this.x0) / CELL), this.nx);
    const gy0 = cl(Math.floor((Math.min(...c.map((p) => p.y)) - m - this.y0) / CELL), this.ny);
    const gy1 = cl(Math.ceil((Math.max(...c.map((p) => p.y)) + m - this.y0) / CELL), this.ny);
    for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) fn(y * this.nx + x, this.at(y * this.nx + x));
  }
  /** Avståndet till ett segment skrivs in i alla rutor i närheten */
  stamp(to: Float32Array, s: Seg, extra = 0) {
    this.each([s.a, s.b], FAR + Math.max(0, s.half), (k, p) => {
      const d = projectOnSegment(p, s.a, s.b).dist - s.half + extra;
      if (d < to[k]) to[k] = d;
    });
  }
  /** Hur gärna man går här: 1 = fritt, mer = trångt */
  cost(k: number) {
    const w = Math.max(0, (700 - this.wall[k]) / 700);
    const f = this.furn[k];
    return 1 + 2.5 * w * w + (f < 0 ? 25 : f < 400 ? 5 * (1 - f / 400) : 0);
  }
  /** Väggar (mittlinjer) på våningen */
  segs: Seg[] = [];
  /** Närmaste fria ruta, på samma sida om väggarna */
  near(p: Point, max = 1500): number {
    let best = -1;
    let bd = max;
    this.each([p], max, (k, q) => {
      if (!this.free(k)) return;
      const d = dist(p, q) + (this.furn[k] < 0 ? 600 : 0);
      if (d < bd && !this.segs.some((s) => crosses(p, q, s))) (bd = d), (best = k);
    });
    return best;
  }
  /** Kortaste vägen från en ruta till alla andra */
  from(k0: number): { d: Float64Array; prev: Int32Array } {
    const d = new Float64Array(this.wall.length).fill(Infinity);
    const prev = new Int32Array(this.wall.length).fill(-1);
    if (k0 < 0) return { d, prev };
    const h = new MaxHeap();
    d[k0] = 0;
    h.push(0, k0);
    for (let k = h.pop(); k >= 0; k = h.pop()) {
      const c = -h.topVal;
      if (c > d[k] + 1e-6) continue;
      const x = k % this.nx;
      const y = (k - x) / this.nx;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || x + dx < 0 || x + dx >= this.nx || y + dy < 0 || y + dy >= this.ny) continue;
          const q = k + dy * this.nx + dx;
          if (!this.free(q)) continue;
          // Inte snett förbi ett hörn
          if (dx && dy && (!this.free(k + dx) || !this.free(k + dy * this.nx))) continue;
          const v = c + (dx && dy ? 1.4142 : 1) * CELL * this.cost(q);
          if (v < d[q] - 1e-6) (d[q] = v), (prev[q] = k), h.push(-v, q);
        }
    }
    return { d, prev };
  }
  path(prev: Int32Array, to: number): Point[] {
    const out: Point[] = [];
    for (let k = to; k >= 0; k = prev[k]) out.push(this.at(k));
    return out.reverse();
  }
  /** Mjukar upp vägen utan att gå närmare väggar och möbler */
  smooth(path: Point[]): Point[] {
    const p = path.slice();
    for (let it = 0; it < 80; it++)
      for (let i = 1; i < p.length - 1; i++) {
        const q = { x: p[i].x * 0.4 + (p[i - 1].x + p[i + 1].x) * 0.3, y: p[i].y * 0.4 + (p[i - 1].y + p[i + 1].y) * 0.3 };
        const a = this.idx(p[i]);
        const b = this.idx(q);
        if (a === b || (this.free(b) && this.wall[b] >= Math.min(this.wall[a], 420) - 20 && this.furn[b] >= Math.min(this.furn[a], 350) - 20)) p[i] = q;
      }
    return p;
  }
}

const TAU = 2 * Math.PI;
const wrap = (a: number) => a - TAU * Math.round(a / TAU);

interface Stop {
  id: string;
  name: string;
  grid: Grid;
  k: number;
  /** Panorera från … till */
  yaw0: number;
  yaw1: number;
  pitch: number;
}

/** Bästa platsen i rummet: där man ser mest av det */
function viewSpot(g: Grid, r: Room, reach: Float64Array): Omit<Stop, 'id' | 'name' | 'grid'> | null {
  const rim = r.inner.map((a, i) => ({ a, b: r.inner[(i + 1) % r.inner.length] }));
  const inside = (p: Point) => pointInPolygon(p, r.inner);
  // Öppna dörrblad skymmer också
  const walls: { a: Point; b: Point }[] = leaves(g.floor);
  // Höga möbler skymmer
  for (const f of g.floor.furniture ?? [])
    if ((f.z ?? 0) < 1300 && (f.z ?? 0) + f.h > 1500 && !furnDef(f.type)?.decor && inside(f.center)) {
      const c = furnCorners(f);
      c.forEach((a, i) => walls.push({ a, b: c[(i + 1) % 4] }));
    }
  const RAYS = 48;
  const HALF = 5; // ±37°
  const cand: number[] = [];
  // I små rum får kameran stå i dörröppningen och titta in, i en öppen planlösning en bit in i rummet intill
  const small = Math.abs(area(r.inner)) < 7e6;
  const margin = r.zoneEdges?.some(Boolean) ? 1200 : small ? 350 : 0;
  const edge = (p: Point) => Math.min(...rim.map((s) => projectOnSegment(p, s.a, s.b).dist));
  g.each(r.inner, margin, (k, p) => {
    if ((!small && ((k % g.nx) % 3 || Math.floor(k / g.nx) % 3)) || !Number.isFinite(reach[k]) || (!inside(p) && !(margin && edge(p) < margin))) return;
    cand.push(k);
  });
  let list = cand.filter((k) => g.wall[k] >= (small ? 300 : 350) && g.furn[k] >= 350);
  if (!list.length) list = cand.filter((k) => g.furn[k] >= 0);
  if (!list.length) list = cand;
  let best: { k: number; i: number; v: number } | null = null;
  for (const k of list) {
    const p = g.at(k);
    const outside = !inside(p);
    const ray = Array.from({ length: RAYS }, (_, i) => {
      const d = { x: Math.cos((i / RAYS) * TAU), y: Math.sin((i / RAYS) * TAU) };
      let t = 9000;
      let enter = Infinity;
      const hits = (s: { a: Point; b: Point }) => {
        const e = sub(s.b, s.a);
        const den = cross(d, e);
        if (Math.abs(den) < 1e-9) return null;
        const w = sub(s.a, p);
        const h = cross(w, e) / den;
        const u = cross(w, d) / den;
        return h <= 0 || u < 0 || u > 1 ? null : h;
      };
      for (const s of rim) {
        const h = hits(s);
        if (h === null) continue;
        // Utifrån dörren: den första kanten är öppningen, sikten räknas till den andra
        if (outside && h < enter) (t = Math.min(t, enter)), (enter = h);
        else if (h < t) t = h;
      }
      if (outside) {
        if (enter > margin * 2) return 0;
        const q = { x: p.x + d.x * (t - 60), y: p.y + d.y * (t - 60) };
        if (g.segs.some((s) => crosses(p, q, s))) return 0;
      }
      for (const s of walls) t = Math.min(t, hits(s) ?? t);
      const seen = outside ? t - enter : t;
      return (Math.max(0, seen) / 1000) ** 2;
    });
    for (let i = 0; i < RAYS; i++) {
      let v = 0;
      for (let j = -HALF; j <= HALF; j++) v += ray[(i + j + RAYS) % RAYS];
      if (!best || v > best.v) best = { k, i, v };
    }
  }
  if (!best) return null;
  const mid = (best.i / RAYS) * TAU;
  const swing = small ? 0.22 : Math.abs(area(r.inner)) > 14e6 ? 0.6 : 0.4;
  return { k: best.k, yaw0: mid - swing, yaw1: mid + swing, pitch: small ? -0.22 : -0.08 };
}
const area = (p: Point[]) => p.reduce((s, a, i) => s + cross(a, p[(i + 1) % p.length]), 0) / 2;

interface Leg {
  pts: Point[];
  stop: Stop | null;
}

interface StairLink {
  lo: Grid;
  hi: Grid;
  bottom: number;
  top: number;
  path: Point[];
}

export function buildTour(house: House, opts: TourOptions): Tour {
  const floors = sortedFloors(house).filter((f) => f.walls.length);
  const world = walkWorld(house, floors[0] ?? house.floors[0]);
  const elev = floorElevations(house);
  const startFloor = floorAtHeight(house, world.start.z);
  const grids = floors.map((f, i) => new Grid(house, world, f, elev.get(f.id) ?? 0, i === 0 ? 400 : 60));
  const gridOf = (f: Floor) => grids.find((g) => g.floor.id === f.id);

  const links: StairLink[] = [];
  for (let i = 0; i + 1 < grids.length; i++) {
    if (grids[i + 1].floor.level !== grids[i].floor.level + 1) continue;
    for (const st of grids[i].floor.stairs ?? []) {
      const s = stairGeometry(st, floorToFloor(grids[i].floor));
      const td = Math.hypot(s.topDir.x, s.topDir.y) || 1;
      const bottom = grids[i].near({ x: s.bottom.x - s.dir.x * 200, y: s.bottom.y - s.dir.y * 200 }, 900);
      const top = grids[i + 1].near({ x: s.top.x + (s.topDir.x / td) * 300, y: s.top.y + (s.topDir.y / td) * 300 }, 900);
      if (bottom >= 0 && top >= 0) links.push({ lo: grids[i], hi: grids[i + 1], bottom, top, path: s.path });
    }
  }

  const missed: string[] = [];
  const legs: Leg[] = [];
  const open = new Set<string>();
  const cache = new Map<string, ReturnType<Grid['from']>>();
  const field = (g: Grid, k: number) => {
    const key = `${g.floor.id}:${k}`;
    if (!cache.has(key)) cache.set(key, g.from(k));
    return cache.get(key)!;
  };
  const walk = (g: Grid, a: number, b: number) => {
    const p = g.smooth(g.path(field(g, a).prev, b));
    // Dörrarna på vägen står öppna
    for (const o of g.floor.openings) {
      if (!isPassable(o) || o.kind === 'oppning' || open.has(o.id)) continue;
      const w0 = g.floor.walls.find((w) => w.id === o.wallId);
      if (!w0) continue;
      const w = shiftedWall(g.floor, w0);
      const L = dist(w.a, w.b) || 1;
      if (p.some((q) => { const r = projectOnSegment(q, w.a, w.b); return r.dist < 150 && Math.abs(r.t * L - o.offset) < o.width / 2; })) open.add(o.id);
    }
    return p;
  };

  let g = gridOf(startFloor) ?? grids[0];
  let at = g ? g.near(world.start.p, 3000) : -1;
  const startAt = at >= 0 ? g.at(at) : world.start.p;
  const left = new Set(grids);
  let carry: Point[] = [];
  while (g && at >= 0) {
    left.delete(g);
    const here = field(g, at);
    const rooms = detectRooms(g.floor);
    const stops: Stop[] = [];
    for (const r of rooms) {
      const id = `${g.floor.id}:${r.key}`;
      if (!opts.rooms.includes(id)) continue;
      const s = viewSpot(g, r, here.d);
      if (s) stops.push({ id, name: r.name, grid: g, ...s });
      else missed.push(r.name);
    }
    // Nästa våning: den närmaste som har valda rum kvar, en trappa i taget
    const wanted = (x: Grid) => opts.rooms.some((id) => id.startsWith(`${x.floor.id}:`));
    const nextLink = () => {
      const need = [...left].filter(wanted);
      if (!need.length) return null;
      const seen = new Set([g]);
      let front = links.filter((l) => l.lo === g || l.hi === g).map((l) => ({ first: l, to: l.lo === g ? l.hi : l.lo }));
      front = front.filter((x) => Number.isFinite(here.d[x.first.lo === g ? x.first.bottom : x.first.top]));
      while (front.length) {
        const hit = front.find((x) => need.includes(x.to));
        if (hit) return hit.first;
        front.forEach((x) => seen.add(x.to));
        front = front.flatMap((x) => links.filter((l) => l.lo === x.to || l.hi === x.to).map((l) => ({ first: x.first, to: l.lo === x.to ? l.hi : l.lo }))).filter((x) => !seen.has(x.to));
      }
      return null;
    };
    const link = nextLink();
    const exit = link ? (link.lo === g ? link.bottom : link.top) : -1;

    // Ordningen: närmaste rummet först, sedan byts vägar som korsar varandra
    const D = (a: number, b: number) => field(g, a).d[b];
    const order: Stop[] = [];
    let cur = at;
    const rest = stops.slice();
    while (rest.length) {
      rest.sort((a, b) => D(cur, a.k) - D(cur, b.k));
      order.push(rest.shift()!);
      cur = order[order.length - 1].k;
    }
    const total = (o: Stop[]) => {
      let sum = 0;
      let c = at;
      for (const s of o) (sum += D(c, s.k)), (c = s.k);
      return sum + (exit >= 0 ? D(c, exit) : 0);
    };
    let bestSum = total(order);
    for (let round = 0; round < 6; round++) {
      let better = false;
      for (let i = 0; i < order.length - 1; i++)
        for (let j = i + 1; j < order.length; j++) {
          const t = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
          const v = total(t);
          if (v < bestSum - 1) {
            order.splice(0, order.length, ...t);
            bestSum = v;
            better = true;
          }
        }
      if (!better) break;
    }
    cur = at;
    for (const s of order) {
      legs.push({ pts: [...carry, ...walk(g, cur, s.k)], stop: s });
      carry = [];
      cur = s.k;
    }
    if (!link) break;
    const up = link.lo === g;
    carry = [...carry, ...walk(g, cur, exit), ...(up ? link.path : link.path.slice().reverse())];
    g = up ? link.hi : link.lo;
    at = up ? link.top : link.bottom;
  }
  for (const x of left) for (const r of detectRooms(x.floor)) if (opts.rooms.includes(`${x.floor.id}:${r.key}`)) missed.push(r.name);

  const frames = toFrames(world, legs, opts, startAt);
  if (opts.orbit) frames.unshift(...orbitFrames(house, world, startAt, frames[0]));
  // Tona in och ut
  const n = Math.min(frames.length >> 1, Math.round(FPS * 0.7));
  for (let i = 0; i < n; i++) {
    frames[i].fade = Math.min(frames[i].fade, i / n);
    frames[frames.length - 1 - i].fade = Math.min(frames[frames.length - 1 - i].fade, i / n);
  }
  return { frames, open, missed };
}

/** Jämnar ut en talserie (sigma i sekunder) */
function gauss(v: number[], sigma: number): number[] {
  const s = sigma * FPS;
  const R = Math.ceil(s * 2.5);
  const w = Array.from({ length: R + 1 }, (_, i) => Math.exp(-(i * i) / (2 * s * s)));
  return v.map((_, i) => {
    let a = 0;
    let b = 0;
    for (let j = -R; j <= R; j++) {
      const q = v[Math.max(0, Math.min(v.length - 1, i + j))];
      a += q * w[Math.abs(j)];
      b += w[Math.abs(j)];
    }
    return a / b;
  });
}

const FOV = 70;

function toFrames(world: WalkWorld, legs: Leg[], opts: TourOptions, start: Point): TourFrame[] {
  const X: number[] = [], Y: number[] = [], Z: number[] = [], H: number[] = [], P: number[] = [], L: string[] = [];
  let yaw = world.start.yaw;
  let z = world.start.z;
  let p = start;
  let tilt = -0.06;
  const put = (label = '', slope = 0) => {
    X.push(p.x), Y.push(p.y), Z.push(z + EYE), H.push(yaw), L.push(label);
    P.push(tilt + slope * 0.3);
  };
  /** Vrid på stället till en vinkel, mjukt i början och slutet */
  const turn = (to: number, rate: number, label = '') => {
    const from = yaw;
    const n = Math.max(1, Math.round((Math.abs(to - from) / rate) * FPS));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      yaw = from + (to - from) * t * t * (3 - 2 * t);
      put(label);
    }
  };
  for (let i = 0; i < FPS * 0.8; i++) put();
  for (const leg of legs) {
    const pts = leg.pts.filter((q, i, a) => !i || dist(q, a[i - 1]) > 1);
    const S = [0];
    for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + dist(pts[i], pts[i - 1]));
    const len = S[S.length - 1] ?? 0;
    let i0 = 0;
    const pos = (s: number) => {
      s = Math.max(0, Math.min(len, s));
      while (i0 > 0 && S[i0] > s) i0--;
      while (i0 < S.length - 2 && S[i0 + 1] < s) i0++;
      const t = pts.length > 1 ? (s - S[i0]) / Math.max(1e-6, S[i0 + 1] - S[i0]) : 0;
      const a = pts[i0], b = pts[Math.min(i0 + 1, pts.length - 1)];
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    };
    const stop = leg.stop!;
    const ahead = (s: number) => {
      const a = pos(s), b = pos(s + 900);
      return dist(a, b) > 60 ? Math.atan2(b.y - a.y, b.x - a.x) : null;
    };
    tilt = -0.06;
    if (len > 200) {
      const h0 = ahead(0);
      if (h0 !== null && Math.abs(wrap(h0 - yaw)) > 0.6) turn(yaw + wrap(h0 - yaw), 1.3);
      let v = 0;
      for (let s = 0; s < len - 5; ) {
        // Börja titta in i rummet strax innan man är framme
        const h = len - s < 700 ? null : ahead(s);
        const diff = h === null ? 0 : wrap(h - yaw);
        yaw += Math.sign(diff) * Math.min(Math.abs(diff) * 0.12, 1.7 / FPS);
        const top = opts.speed * Math.max(0.25, Math.cos(Math.min(1.4, Math.abs(diff))));
        const want = Math.min(top, Math.sqrt(2 * 700 * (len - s)) + 40);
        v += Math.max(-1200 / FPS, Math.min(700 / FPS, want - v));
        s += Math.max(30, v) / FPS;
        p = pos(s);
        const g = groundAt(world, p, z) ?? z;
        const slope = Math.max(-1, Math.min(1, (g - z) / 60));
        z = g;
        if (len - s < 600) tilt = stop.pitch;
        put(len - s < 900 ? stop.name : '', slope);
      }
    }
    // Panorera åt det håll som ligger närmast först
    const a = wrap(stop.yaw0 - yaw), b = wrap(stop.yaw1 - yaw);
    const [first, second] = Math.abs(a) <= Math.abs(b) ? [a, a + (stop.yaw1 - stop.yaw0)] : [b, b - (stop.yaw1 - stop.yaw0)];
    const base = yaw;
    tilt = stop.pitch;
    turn(base + first, 1.1, stop.name);
    turn(base + second, 0.45 * Math.sqrt(opts.speed / 1000), stop.name);
    for (let i = 0; i < FPS * 0.4; i++) put(stop.name);
  }
  const [gx, gy, gz, gh, gp] = [gauss(X, 0.12), gauss(Y, 0.12), gauss(Z, 0.25), gauss(H, 0.25), gauss(P, 0.6)];
  return X.map((_, i) => ({ x: gx[i], y: gy[i], z: gz[i], yaw: gh[i], pitch: gp[i], fov: FOV, fade: 1, label: L[i] }));
}

/** Ett varv runt huset från luften, som slutar framför entrén och sjunker ner till den */
function orbitFrames(house: House, world: WalkWorld, start: Point, first: TourFrame): TourFrame[] {
  const b = bounds(house.floors);
  const c = { x: b.center[0] * 1000, y: b.center[1] * 1000 };
  const R = b.size * 1000 * 0.95 + 3000;
  const top = R * 0.45;
  const out = { x: -Math.cos(world.start.yaw), y: -Math.sin(world.start.yaw) };
  // Är det fritt ut från startplatsen?
  const prints = house.floors.flatMap((f) => buildingFootprint(f).outer);
  let clear = true;
  for (let s = 0; s <= 5000; s += 150) {
    const q = { x: start.x + out.x * s, y: start.y + out.y * s };
    if (prints.some((pl) => pointInPolygon(q, pl))) clear = false;
    if (world.segs.some((g) => world.start.z < g.z1 && world.start.z + EYE > g.z0 && projectOnSegment(q, g.a, g.b).dist < g.half + 150)) clear = false;
  }
  const q4 = { x: start.x + out.x * 5000, y: start.y + out.y * 5000 };
  const end = Math.atan2(q4.y - c.y, q4.x - c.x);
  const look = (x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number): TourFrame => ({
    x, y, z, yaw: Math.atan2(ty - y, tx - x), pitch: Math.atan2(tz - z, Math.hypot(tx - x, ty - y)), fov, fade: 1, label: '',
  });
  const N = FPS * 11;
  const res: TourFrame[] = [];
  const arc = 1.35 * Math.PI;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    // Mjukt slut när kameran ska sjunka, annars jämn fart
    const k = clear ? (t < 0.8 ? t * 1.1 : 0.88 + 0.12 * Math.sin(((t - 0.8) / 0.2) * (Math.PI / 2))) : t;
    const a = end - arc * (1 - k);
    res.push(look(c.x + Math.cos(a) * R, c.y + Math.sin(a) * R, top + world.start.z, c.x, c.y, world.start.z + 2000, 55));
  }
  if (!clear) {
    // Inte fritt: klipp till startplatsen genom svart
    const n = Math.round(FPS * 0.5);
    for (let i = 0; i < n; i++) (res[res.length - 1 - i].fade = i / n), void 0;
    return res;
  }
  const A = res[res.length - 1];
  const M = FPS * 4;
  for (let i = 1; i <= M; i++) {
    const t = i / M;
    const k = t * t * (3 - 2 * t);
    // Kurva som planar ut framför entrén
    const B = { x: q4.x, y: q4.y, z: first.z + 500 };
    const q = (a: number, m: number, e: number) => (1 - k) * (1 - k) * a + 2 * k * (1 - k) * m + k * k * e;
    const yaw = A.yaw + wrap(first.yaw - A.yaw) * k;
    res.push({ x: q(A.x, B.x, first.x), y: q(A.y, B.y, first.y), z: q(A.z, B.z, first.z), yaw, pitch: A.pitch + (first.pitch - A.pitch) * k, fov: 55 + (first.fov - 55) * k, fade: 1, label: '' });
  }
  return res;
}
