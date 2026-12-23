// Takfönster: sparas på våningen under taket med mittpunkt i planen, bredd och längd uppför takfallet.
// Var det hamnar i taket (lutning, höjd, ljusschaktet ner till innertaket) räknas fram ur takmodellen,
// så att fönstret följer med när taket ändras.
import { ceilingZ, planeZ, roofCovers } from './ceiling';
import { chimneys } from './chimney';
import { halfPlane, pointInPolygon, polygonArea } from './geometry';
import { floorElevations } from './levels';
import { newId, wallDir } from './ops';
import { cutHole, roofModel, type P3, type RoofModel, type RoofPoly } from './roof';
import { detectRooms, roomAt, type Room } from './rooms';
import type { Floor, House, Point, RoofWindow, RoofWindowOpening } from './types';
import { shiftedWall } from './wallshift';

/** Vanliga storlekar (karmens yttermått, bredd × längd i mm) */
export const ROOF_WINDOW_SIZES: [number, number][] = [
  [550, 780],
  [550, 980],
  [780, 980],
  [780, 1180],
  [780, 1400],
  [1140, 1180],
  [1140, 1400],
];

export const ROOF_WINDOW_OPENINGS: { id: RoofWindowOpening; label: string }[] = [
  { id: 'vrid', label: 'Vridhängt' },
  { id: 'topp', label: 'Topphängt' },
  { id: 'fast', label: 'Fast glas' },
];

/** Karmens och bågens bredd runt glaset (mm) */
export const ROOF_WINDOW_FRAME = 85;

export interface RoofWin {
  rw: RoofWindow;
  floor: Floor;
  /** Varför det inte kan byggas där det ligger (null = byggt) */
  problem: string | null;
  /** Konturen sedd uppifrån, i ordningen nedre vänster, nedre höger, övre höger, övre vänster */
  hole: Point[];
  /** Riktningen längs takfoten och uppför takfallet (i planen, längd 1) */
  a: Point;
  u: Point;
  /** Lutningen (grader) */
  pitch: number;
  /** Mittpunkten i takytan */
  c: P3;
  /** Takytans normal, uppåt */
  n: P3;
  /** Takytan den sitter i */
  poly: RoofPoly | null;
  room: Room | null;
  /** Öppningens nedre och övre kant i innertaket, över golvet (mm) */
  low: number;
  high: number;
  /** Ljusschaktets djup i mitten, från taket ner till innertaket (mm, lodrätt) */
  shaft: number;
}

/** Glasytan (m²) */
export const roofGlass = (rw: RoofWindow) => (Math.max(0, rw.width - 2 * ROOF_WINDOW_FRAME) * Math.max(0, rw.length - 2 * ROOF_WINDOW_FRAME)) / 1e6;

/** Samma plan? (takytan kan vara delad i flera bitar, t.ex. runt en takkupa) */
export const samePlane = (p: RoofPoly, q: RoofPoly, at: Point) =>
  [at, { x: at.x + 1000, y: at.y }, { x: at.x, y: at.y + 1000 }].every((x) => {
    const z1 = planeZ(p, x);
    const z2 = planeZ(q, x);
    return z1 !== null && z2 !== null && Math.abs(z1 - z2) < 8;
  });

function place(house: House, model: RoofModel | null, floor: Floor, rooms: Room[], elev: number, rw: RoofWindow, others: RoofWin[]): RoofWin {
  let poly: RoofPoly | null = null;
  let z = Infinity;
  for (const p of model?.polys ?? []) {
    if (!roofCovers(p, floor, elev, rw.at)) continue;
    const pz = planeZ(p, rw.at);
    if (pz !== null && pz < z) [poly, z] = [p, pz];
  }
  const shape = (a: Point, u: Point, cos: number) => {
    const w = rw.width / 2;
    const l = (rw.length / 2) * cos;
    return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([s, t]) => ({ x: rw.at.x + a.x * w * s + u.x * l * t, y: rw.at.y + a.y * w * s + u.y * l * t }));
  };
  if (!model || !poly) {
    const a = { x: 1, y: 0 };
    const u = { x: 0, y: -1 };
    return {
      rw, floor, a, u, poly: null, pitch: 0, c: { ...rw.at, z: elev }, n: { x: 0, y: 0, z: 1 }, hole: shape(a, u, 1), room: null, low: 0, high: 0, shaft: 0,
      problem: `Det finns inget tak rakt ovanför här på ${floor.name}. Flytta fönstret, eller lägg det på våningen närmast under taket.`,
    };
  }
  // Uppför takfallet = dit takytan stiger
  const gx = (planeZ(poly, { x: rw.at.x + 1000, y: rw.at.y })! - z) / 1000;
  const gy = (planeZ(poly, { x: rw.at.x, y: rw.at.y + 1000 })! - z) / 1000;
  const g = Math.hypot(gx, gy);
  const cos = 1 / Math.sqrt(1 + g * g);
  const u = g > 1e-3 ? { x: gx / g, y: gy / g } : { x: -poly.along.y, y: poly.along.x };
  const a = { x: -u.y, y: u.x };
  const hole = shape(a, u, cos);
  const own = poly;
  const plane = model.polys.filter((p) => p.kind === 'roof' && p.wing === own.wing && samePlane(p, own, rw.at));
  const room = roomAt(rooms, rw.at);
  const mid = (i: number, j: number) => ({ x: (hole[i].x + hole[j].x) / 2, y: (hole[i].y + hole[j].y) / 2 });
  // Karmen behöver lite tak runt om för intäckningsplåten
  const M = 120;
  const rim = [...hole, mid(0, 1), mid(1, 2), mid(2, 3), mid(3, 0)].map((p) => {
    const d = Math.hypot(p.x - rw.at.x, p.y - rw.at.y) || 1;
    return { x: p.x + ((p.x - rw.at.x) / d) * M, y: p.y + ((p.y - rw.at.y) / d) * M };
  });
  const cz = (p: Point) => Math.min(ceilingZ(model, own, p) ?? z, planeZ(own, p)! - 20);
  const lowP = mid(0, 1);
  const highP = mid(2, 3);

  let problem: string | null = null;
  if (!rim.every((p) => plane.some((q) => pointInPolygon(p, q.pts)))) problem = 'Fönstret ligger för nära takets kant, nocken eller en takkupa. Flytta det eller välj ett mindre.';
  else if (!room || room.type === 'ute') problem = 'Det finns inget rum under fönstret. Flytta in det över ett rum.';
  else {
    const wall = floor.walls.find((w0) => {
      if (w0.kind === 'racke' || w0.kind === 'oppen') return false;
      const w = shiftedWall(floor, w0);
      const d = wallDir(w);
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      const h = w.thickness / 2;
      for (let s = 0; s <= L; s += 50) for (const k of [-h, 0, h]) if (pointInPolygon({ x: w.a.x + d.x * s - d.y * k, y: w.a.y + d.y * s + d.x * k }, hole)) return true;
      return false;
    });
    if (wall) problem = 'Det går en vägg rakt under fönstret. Flytta det så att det hamnar över ett rum.';
    else if (chimneys(house).some((ch) => ch.roofZ !== null && near(ch.center, hole, ch.size / 2 + 150))) problem = 'Fönstret ligger för nära skorstenen. Flytta det.';
    else if (others.some((o) => !o.problem && overlap(o.hole, hole, 100))) problem = 'Fönstret ligger på eller för nära ett annat takfönster.';
  }
  return {
    rw, floor, a, u, hole, poly, room, problem,
    pitch: (Math.atan(g) * 180) / Math.PI,
    c: { ...rw.at, z },
    n: { x: -gx * cos, y: -gy * cos, z: cos },
    low: cz(lowP) - elev,
    high: cz(highP) - elev,
    shaft: z - cz(rw.at),
  };
}

const near = (p: Point, poly: Point[], d: number) =>
  pointInPolygon(p, poly) ||
  poly.some((q, i) => {
    const r = poly[(i + 1) % poly.length];
    const L2 = (r.x - q.x) ** 2 + (r.y - q.y) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((p.x - q.x) * (r.x - q.x) + (p.y - q.y) * (r.y - q.y)) / L2));
    return Math.hypot(p.x - q.x - (r.x - q.x) * t, p.y - q.y - (r.y - q.y) * t) < d;
  });

/** Ligger två rektanglar på varandra, eller närmare än d? (skiljande axel) */
export function overlap(p: Point[], q: Point[], d: number): boolean {
  for (const poly of [p, q])
    for (let i = 0; i < 2; i++) {
      const e = { x: poly[i + 1].x - poly[i].x, y: poly[i + 1].y - poly[i].y };
      const l = Math.hypot(e.x, e.y) || 1;
      const s = (r: Point[]) => r.map((v) => (v.x * e.x + v.y * e.y) / l);
      const [sp, sq] = [s(p), s(q)];
      if (Math.min(...sq) - Math.max(...sp) > d || Math.min(...sp) - Math.max(...sq) > d) return false;
    }
  return true;
}

const cache = new WeakMap<House, RoofWin[]>();

/** Alla takfönster i huset, även de som inte går att bygga (problem) */
export function roofWindows(house: House): RoofWin[] {
  const hit = cache.get(house);
  if (hit) return hit;
  const out: RoofWin[] = [];
  if (house.floors.some((f) => f.roofWindows?.length)) {
    const model = roofModel(house);
    const elev = floorElevations(house);
    for (const f of house.floors) {
      if (!f.roofWindows?.length) continue;
      const rooms = detectRooms(f);
      for (const rw of f.roofWindows) out.push(place(house, model, f, rooms, elev.get(f.id) ?? 0, rw, out));
    }
  }
  cache.set(house, out);
  return out;
}

/** De som går att bygga */
export const builtRoofWindows = (house: House) => roofWindows(house).filter((w) => !w.problem);

/** Provar var ett fönster hamnar utan att lägga in det */
export function tryRoofWindow(house: House, floor: Floor, rw: RoofWindow): RoofWin {
  return place(house, roofModel(house), floor, detectRooms(floor), floorElevations(house).get(floor.id) ?? 0, rw, roofWindows(house).filter((x) => x.rw.id !== rw.id));
}

/** Sitter fönstret i den här takytan? Jämförs på läget, för takmodellen räknas om och ger nya objekt varje gång. */
function holds(poly: RoofPoly, w: RoofWin): boolean {
  if (poly.kind !== 'roof' || !w.poly || !samePlane(poly, w.poly, w.rw.at)) return false;
  const sign = polygonArea(w.hole) > 0 ? 1 : -1;
  const common = w.hole.reduce<Point[]>((p, a, i) => (p.length < 3 ? [] : halfPlane(p, a, w.hole[(i + 1) % 4], sign)), poly.pts);
  return common.length >= 3 && Math.abs(polygonArea(common)) > 10;
}

/** Takytorna med hål för takfönstren (bara för 3D – beräkningarna använder de hela ytorna) */
export function cutRoofPolys(polys: RoofPoly[], wins: RoofWin[]): RoofPoly[] {
  return wins.reduce((list, w) => list.flatMap((p) => (holds(p, w) ? cutHole(p, w.hole) : [p])), polys);
}

/** En konvex bit av innertaket under takytan poly, minus takfönstrens öppningar */
export function cutCeiling(piece: Point[], poly: RoofPoly, wins: RoofWin[]): Point[][] {
  let list = [piece];
  for (const w of wins) {
    if (!holds(poly, w)) continue;
    const h = polygonArea(w.hole) > 0 ? w.hole : w.hole.slice().reverse();
    list = list.flatMap((p) => {
      const out: Point[][] = [];
      let rest = p;
      for (let i = 0; i < h.length && rest.length >= 3; i++) {
        const part = halfPlane(rest, h[i], h[(i + 1) % h.length], -1);
        if (part.length >= 3 && Math.abs(polygonArea(part)) > 10) out.push(part);
        rest = halfPlane(rest, h[i], h[(i + 1) % h.length], 1);
      }
      return rest.length >= 3 && Math.abs(polygonArea(rest)) > 10 ? out : [p];
    });
  }
  return list;
}

/** Innertakets höjd vid takfönstrets kant (absolut) – dit ljusschaktets sidor går */
export function shaftBottom(model: RoofModel, w: RoofWin, p: Point): number {
  const z = planeZ(w.poly!, p)!;
  return Math.min(z - 20, ceilingZ(model, w.poly!, p) ?? z);
}

export function addRoofWindow(floor: Floor, at: Point, size: { width: number; length: number; opens?: RoofWindowOpening }): { floor: Floor; id: string } {
  const rw: RoofWindow = { id: newId('tf'), at: { x: Math.round(at.x), y: Math.round(at.y) }, width: size.width, length: size.length };
  if (size.opens && size.opens !== 'vrid') rw.opens = size.opens;
  return { floor: { ...floor, roofWindows: [...(floor.roofWindows ?? []), rw] }, id: rw.id };
}

export const updateRoofWindow = (floor: Floor, id: string, patch: Partial<RoofWindow>): Floor => ({
  ...floor,
  roofWindows: (floor.roofWindows ?? []).map((w) => (w.id === id ? { ...w, ...patch } : w)),
});

export function deleteRoofWindow(floor: Floor, id: string): Floor {
  const rest = (floor.roofWindows ?? []).filter((w) => w.id !== id);
  const f: Floor = { ...floor, roofWindows: rest };
  if (!rest.length) delete f.roofWindows;
  return f;
}

/** Fönstrets hörn i takytan, i samma ordning som hole. inset = så här långt innanför kanten (mm) */
export function roofWinCorners(w: RoofWin, inset = 0): P3[] {
  const s = Math.sin((w.pitch * Math.PI) / 180);
  const cos = w.n.z;
  const hw = w.rw.width / 2 - inset;
  const hl = w.rw.length / 2 - inset;
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => ({
    x: w.c.x + w.a.x * hw * i + w.u.x * hl * cos * j,
    y: w.c.y + w.a.y * hw * i + w.u.y * hl * cos * j,
    z: w.c.z + hl * s * j,
  }));
}
