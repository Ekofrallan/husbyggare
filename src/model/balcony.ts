// Balkonger på övervåningen. En balkong sitter fast i en yttervägg, som en dörr eller ett fönster, och
// följer med när väggen flyttas. Härifrån räknas golvet, räcket, stolparna och vad som är fel fram.
import { add, dist, dot, mul, pointInPolygon, projectOnSegment, sub } from './geometry';
import { floorBelow, floorElevations, sortedFloors } from './levels';
import { collinearChain, newId, openingsOverlap, addOpening, deleteOpening, updateOpening, wallDir, wallLength } from './ops';
import { roofModel, roofZAt } from './roof';
import { buildingFootprint, detectRooms, type Room } from './rooms';
import { terrain } from './terrain';
import type { Balcony, BalconyRail, BalconySupport, Floor, House, Opening, Point, Wall } from './types';
import { outwardNormal } from './wallgeom';
import { shiftedWall } from './wallshift';

export const BALCONY_SUPPORTS: { id: BalconySupport; label: string; hint: string }[] = [
  { id: 'stolpar', label: 'Stolpar', hint: 'Balkongen vilar på en regel i väggen och på stolpar med plintar i ytterkanten. Enklast att bygga och går att göra djup.' },
  { id: 'utkragad', label: 'Utkragad', hint: 'Bjälkarna fortsätter ut från husets bjälklag, utan stolpar. Passar grunda balkonger.' },
];
export const BALCONY_RAILS: { id: BalconyRail; label: string }[] = [
  { id: 'spjalor', label: 'Spjälor' },
  { id: 'glas', label: 'Glas' },
];

/** Mått (mm) */
export const BALC = {
  /** Golvet ligger så här mycket under golvet inne */
  step: 20,
  board: 28,
  joist: 195,
  beam: 225,
  post: 115,
  rail: 1100,
  /** Räcket sitter så här långt in från kanten */
  inset: 45,
  /** Så djup kan en utkragad balkong vara innan vi varnar */
  maxCantilever: 1200,
  /** Längsta spann för golvreglarna, 45 × 195 */
  maxSpan: 3000,
  minW: 800,
  minD: 500,
  maxW: 15000,
  maxD: 5000,
};

export interface Balc {
  b: Balcony;
  floor: Floor;
  /** Riktning längs väggen och rakt ut från huset */
  u: Point;
  out: Point;
  /** Mitten på balkongens kant mot fasaden */
  c: Point;
  /** Hörnen: två mot väggen, sedan de två yttre */
  poly: [Point, Point, Point, Point];
  /** Golvets höjd, och undersidan av golvreglarna */
  z: number;
  under: number;
  /** Räckets sträckor (mitt i räcket) */
  rails: { a: Point; b: Point }[];
  posts: { p: Point; z0: number }[];
  /** Golvytan utanför huset, m² */
  area: number;
  /** Dörrar som leder ut på balkongen */
  doors: Opening[];
  /** Går inte att bygga: varför */
  problem?: string;
  warnings: string[];
}

export const supportOf = (b: Balcony): BalconySupport => b.support ?? 'stolpar';
export const railOf = (b: Balcony): BalconyRail => b.rail ?? 'spjalor';

const isDoor = (o: Opening) => o.kind !== 'fonster';

function nearPoly(p: Point, polys: Point[][], tol: number) {
  return polys.some((c) => pointInPolygon(p, c) || c.some((q, i) => projectOnSegment(p, q, c[(i + 1) % c.length]).dist < tol));
}

function compute(house: House, floor: Floor, b: Balcony, rooms: Room[], fp: Point[][]): Balc | null {
  const w0 = floor.walls.find((w) => w.id === b.wallId);
  if (!w0) return null;
  const w = shiftedWall(floor, w0);
  const outer = outwardNormal(w, rooms);
  const u = wallDir(w);
  const out = outer ?? { x: -u.y, y: u.x };
  const c = add(add(w.a, mul(u, b.offset)), mul(out, w.thickness / 2));
  const at = (s: number, d: number) => add(add(c, mul(u, s)), mul(out, d));
  const [W, D] = [b.width, b.depth];
  const poly: Balc['poly'] = [at(-W / 2, 0), at(W / 2, 0), at(W / 2, D), at(-W / 2, D)];
  const elev = floorElevations(house).get(floor.id) ?? 0;
  const z = elev - BALC.step;
  const land = terrain(house);
  const ground = (p: Point) => land?.at(p) ?? 0;
  const warnings: string[] = [];
  let problem: string | undefined;

  // Hur mycket av golvet som ligger utanför huset (balkongen kan sitta i ett inåtgående hörn)
  const N = 20;
  let free = 0;
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) if (!fp.some((q) => pointInPolygon(at(((i + 0.5) / N - 0.5) * W, ((j + 0.5) / N) * D), q))) free++;
  const area = ((W * D) / 1e6) * (free / (N * N));

  // Räcket: de tre fria sidorna, men inte där huset redan står
  const g = BALC.inset;
  const pts = [at(-W / 2 + g, 0), at(-W / 2 + g, D - g), at(W / 2 - g, D - g), at(W / 2 - g, 0)];
  const rails: Balc['rails'] = [];
  for (let k = 0; k < 3; k++) {
    const [p, q] = [pts[k], pts[k + 1]];
    const L = dist(p, q);
    const n = Math.max(1, Math.ceil(L / 25));
    const pt = (i: number) => ({ x: p.x + ((q.x - p.x) * i) / n, y: p.y + ((q.y - p.y) * i) / n });
    let start = -1;
    for (let i = 0; i <= n + 1; i++) {
      const open = i <= n && !nearPoly(pt(i), fp, 20);
      if (open && start < 0) start = i;
      if (!open && start >= 0) {
        if (((i - 1 - start) * L) / n > 100) rails.push({ a: pt(start), b: pt(i - 1) });
        start = -1;
      }
    }
  }

  const doors = floor.openings.filter((o) => {
    if (!isDoor(o)) return false;
    const v0 = floor.walls.find((x) => x.id === o.wallId);
    if (!v0) return false;
    const v = shiftedWall(floor, v0);
    const n = outwardNormal(v, rooms);
    if (!n) return false;
    const p = add(add(v.a, mul(wallDir(v), o.offset)), mul(n, v.thickness / 2 + 60));
    return pointInPolygon(p, poly);
  });

  // Stolpar i ytterkanten, högst 3 m mellan
  const posts: Balc['posts'] = [];
  const below = floorBelow(house, floor);
  const belowFp = below ? buildingFootprint(below).outer : [];
  const overRoom = (p: Point) => belowFp.some((q) => pointInPolygon(p, q));
  if (supportOf(b) === 'stolpar') {
    const m = 100 + BALC.post / 2;
    const span = W - 2 * m;
    const n = Math.max(1, Math.ceil(span / 3000));
    for (let i = 0; i <= n; i++) {
      const p = at(-W / 2 + m + (span * i) / n, D - m);
      if (!overRoom(p) && !fp.some((q) => pointInPolygon(p, q))) posts.push({ p, z0: ground(p) });
    }
  }

  const mid = at(0, D / 2);
  if (!outer) problem = 'Balkongen måste sitta på en yttervägg. Dra den till en vägg mot det fria.';
  else if (z - ground(mid) < 800) problem = 'Balkongen sitter för nära marken. Rita den på övervåningen. En uteplats på marken ritar du med Tomt eller Grund.';
  else if (free < N * N * 0.6) problem = 'En stor del av balkongen hamnar inne i huset. Flytta den eller gör den mindre.';
  else {
    const roof = roofModel(house);
    let hit = 0;
    for (let i = 0; i <= 6; i++)
      for (let j = 1; j <= 4; j++) {
        const rz = roofZAt(roof, at((i / 6 - 0.5) * (W - 200), (j / 4) * (D - 100)), z - 250);
        if (rz !== null && rz < z + 1900) hit++;
      }
    if (hit) problem = 'Taket är i vägen för balkongen. Flytta den, till exempel till en gavel, eller gör den grundare.';
  }
  if (!problem) {
    if (overRoom(mid)) warnings.push(`Balkongen ligger över ett rum på ${below!.name}. Då är den en takterrass och behöver isolering, tätskikt och avvattning. Det räknar appen inte med.`);
    if (!doors.length) warnings.push('Det finns ingen dörr ut till balkongen.');
    if (supportOf(b) === 'utkragad' && D > BALC.maxCantilever)
      warnings.push(`En utkragad balkong brukar vara högst ca ${BALC.maxCantilever / 10} cm djup. Välj stolpar eller gör den grundare.`);
    if (supportOf(b) === 'stolpar' && D > BALC.maxSpan) warnings.push('Så djupa balkonger behöver grövre reglar eller en extra rad stolpar. Konstruktören bestämmer.');
    // Stolpar mitt framför en dörr eller garageport på våningen under
    if (below && posts.length) {
      const rb = detectRooms(below);
      for (const o of below.openings) {
        const v0 = below.walls.find((x) => x.id === o.wallId);
        if (!isDoor(o) || !v0) continue;
        const v = shiftedWall(below, v0);
        const n = outwardNormal(v, rb);
        if (!n) continue;
        const p0 = add(v.a, mul(wallDir(v), o.offset));
        const reach = o.kind === 'garageport' ? 6000 : 1500;
        const bad = posts.some(({ p }) => {
          const r = sub(p, p0);
          const d = dot(r, n);
          return d > 0 && d < reach && Math.abs(dot(r, wallDir(v))) < o.width / 2 + BALC.post / 2;
        });
        if (bad) {
          warnings.push(`En stolpe står framför ${o.kind === 'garageport' ? 'garageporten' : 'en dörr'} på ${below.name}. Ändra bredden eller flytta balkongen.`);
          break;
        }
      }
    }
  }
  return { b, floor, u, out, c, poly, z, under: z - BALC.board - BALC.joist, rails, posts, area, doors, problem, warnings };
}

const cache = new WeakMap<House, Balc[]>();

/** Alla balkonger i huset, även de som inte går att bygga (problem) */
export function balconies(house: House): Balc[] {
  const hit = cache.get(house);
  if (hit) return hit;
  const res: Balc[] = [];
  for (const f of sortedFloors(house)) {
    if (!f.balconies?.length) continue;
    const rooms = detectRooms(f);
    const fp = buildingFootprint(f).outer;
    for (const b of f.balconies) {
      const r = compute(house, f, b, rooms, fp);
      if (r) res.push(r);
    }
  }
  cache.set(house, res);
  return res;
}

export const builtBalconies = (house: House) => balconies(house).filter((x) => !x.problem);

/** Hur en tänkt balkong skulle bli (medan man pekar) */
export const tryBalcony = (house: House, floor: Floor, b: Balcony) => compute(house, floor, b, detectRooms(floor), buildingFootprint(floor).outer);

export type BalconySpot = Pick<Balcony, 'wallId' | 'offset'>;

/**
 * Platsen på närmaste yttervägg. Mitten fäster mot dörrar och fönster, och kanterna mot husets hörn.
 * tol = så nära (mm) den fäster, 0 = inte alls.
 */
export function balconySpot(floor: Floor, p: Point, width: number, reach = 3000, tol = 150): BalconySpot | null {
  const rooms = detectRooms(floor);
  let best: { w: Wall; d: number } | null = null;
  for (const w of floor.walls) {
    if ((w.kind !== 'yttervagg' && w.kind !== 'kallvagg') || !outwardNormal(w, rooms)) continue;
    const d = projectOnSegment(p, w.a, w.b).dist;
    if (d <= reach && (!best || d < best.d)) best = { w, d };
  }
  if (!best) return null;
  const { w } = best;
  const u = wallDir(w);
  // Hela den raka fasaden, även om den är delad i flera väggar
  const chain = collinearChain(floor, w).filter((x) => x.kind === 'yttervagg' || x.kind === 'kallvagg');
  const pos = (q: Point) => dot(sub(q, w.a), u);
  const ends = chain.flatMap((x) => [pos(x.a), pos(x.b)]);
  const e = w.thickness / 2;
  const lo = Math.min(...ends) - e;
  const hi = Math.max(...ends) + e;
  let s = pos(p);
  if (tol > 0) {
    const marks = [lo + width / 2, hi - width / 2];
    for (const o of floor.openings) {
      const x = chain.find((v) => v.id === o.wallId);
      if (x) marks.push(pos(add(x.a, mul(wallDir(x), o.offset))));
    }
    const m = marks.reduce((a, v) => (Math.abs(v - s) < Math.abs(a - s) ? v : a), Infinity);
    s = Math.abs(m - s) < tol ? m : Math.round(s / 50) * 50;
  }
  s = hi - lo >= width ? Math.max(lo + width / 2, Math.min(hi - width / 2, s)) : (lo + hi) / 2;
  // Fäst i den vägg som mitten hamnar på
  const q = add(w.a, mul(u, s));
  const host = chain.reduce((a, x) => (projectOnSegment(q, x.a, x.b).dist < projectOnSegment(q, a.a, a.b).dist - 1 ? x : a), w);
  return { wallId: host.id, offset: Math.round(dot(sub(q, host.a), wallDir(host))) };
}

export function addBalcony(floor: Floor, b: Omit<Balcony, 'id'>): { floor: Floor; id: string } {
  const id = newId('bk');
  return { floor: { ...floor, balconies: [...(floor.balconies ?? []), { ...b, id }] }, id };
}

export const updateBalcony = (floor: Floor, id: string, patch: Partial<Omit<Balcony, 'id'>>): Floor => ({
  ...floor,
  balconies: (floor.balconies ?? []).map((b) => (b.id === id ? { ...b, ...patch } : b)),
});

export function deleteBalcony(floor: Floor, id: string): Floor {
  const list = (floor.balconies ?? []).filter((b) => b.id !== id);
  return { ...floor, balconies: list.length ? list : undefined };
}

/** Var en dörr ut får plats: så nära balkongens mitt som går. null = ingen plats */
function doorSpot(x: Balc, width: number): { wallId: string; offset: number } | null {
  const w = x.floor.walls.find((v) => v.id === x.b.wallId);
  if (!w) return null;
  const L = wallLength(w);
  const max = x.b.width / 2 - width / 2;
  for (let d = 0; d <= max; d += 50)
    for (const s of d ? [-1, 1] : [1]) {
      const offset = Math.round(x.b.offset + s * d);
      if (offset < width / 2 + 100 || offset > L - width / 2 - 100) continue;
      if (!openingsOverlap(x.floor, w.id, offset, width + 100)) return { wallId: w.id, offset };
    }
  return null;
}

/**
 * Sätt in en dörr ut: skjutdörr av glas om den får plats, annars en vanlig dörr. Är väggen full byts
 * fönstret närmast balkongens mitt mot en dörr. null = ingen plats alls
 */
export function addBalconyDoor(x: Balc): { floor: Floor; swap: boolean } | null {
  const u = wallDir(x.floor.walls.find((v) => v.id === x.b.wallId)!);
  // Dörren slår utåt: vänster sida om väggen är +1
  const swing = -u.y * x.out.x + u.x * x.out.y > 0 ? 1 : -1;
  for (const [kind, width] of [['skjutdorr', 1600], ['dorr', 900]] as const) {
    const s = doorSpot(x, width);
    if (s) return { floor: addOpening(x.floor, s.wallId, kind, s.offset, swing, true), swap: false };
  }
  const near = (o: Opening) => Math.abs(o.offset - x.b.offset);
  const win = x.floor.openings
    .filter((o) => o.wallId === x.b.wallId && o.kind === 'fonster' && o.width >= 900 && near(o) + o.width / 2 <= x.b.width / 2)
    .sort((a, b) => near(a) - near(b))[0];
  if (!win) return null;
  const f = addOpening(deleteOpening(x.floor, win.id), win.wallId, win.width >= 1400 ? 'skjutdorr' : 'dorr', win.offset, swing, true);
  const door = f.openings[f.openings.length - 1];
  return { floor: win.width >= 1400 ? updateOpening(f, door.id, { width: win.width }) : f, swap: true };
}
