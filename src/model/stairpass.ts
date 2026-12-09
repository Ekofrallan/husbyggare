// Trappor som kommer upp genom en vägg eller ett räcke på våningen ovanför.
// Där trappans hål (konturen sett uppifrån) korsar en vägg får väggen en automatisk öppning –
// ingenting sparas i husfilen, öppningarna räknas fram varje gång ur trappan och väggarna.
import { pointInPolygon, projectOnSegment, segmentIntersection } from './geometry';
import { openSideSpans } from './defaults';
import { floorBelow, floorToFloor, stairGeometry } from './levels';
import type { Floor, House, Opening, Point, Wall } from './types';
import { isWindowPass, windowPassOpenings } from './tallwindow';

/** Id-prefix för automatiska öppningar (kan inte markeras eller ändras) */
export const STAIR_PASS_PREFIX = 'trappgenomgang:';
export const isStairPass = (o: Opening) => o.id.startsWith(STAIR_PASS_PREFIX);
/** Automatisk öppning (trappa eller högt fönster från våningen under) – kan inte markeras */
export const isAutoOpening = (o: Opening) => isStairPass(o) || isWindowPass(o);

/** Kortaste avstånd från en punkt till en polygons kant */
function edgeDist(p: Point, poly: Point[]) {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, projectOnSegment(p, poly[i], poly[(i + 1) % poly.length]).dist);
  return d;
}

/** Delar av väggens centrumlinje (avstånd från a, mm) som ligger inne i polygonen */
function insideIntervals(w: Wall, poly: Point[]): [number, number][] {
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  if (L < 1) return [];
  const ts = [0, 1];
  for (let i = 0; i < poly.length; i++) {
    const x = segmentIntersection(w.a, w.b, poly[i], poly[(i + 1) % poly.length]);
    if (x && x.t > 0 && x.t < 1 && x.u >= -1e-9 && x.u <= 1 + 1e-9) ts.push(x.t);
  }
  ts.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const t0 = ts[i];
    const t1 = ts[i + 1];
    if ((t1 - t0) * L < 1) continue;
    const m = { x: w.a.x + ((w.b.x - w.a.x) * (t0 + t1)) / 2, y: w.a.y + ((w.b.y - w.a.y) * (t0 + t1)) / 2 };
    // En vägg som bara går längs hålets kant räknas inte
    if (!pointInPolygon(m, poly) || edgeDist(m, poly) < 25) continue;
    const last = out.at(-1);
    if (last && Math.abs(last[1] - t0 * L) < 1) last[1] = t1 * L;
    else out.push([t0 * L, t1 * L]);
  }
  return out;
}

/** Öppningar som uppstår där trappor från våningen under kommer upp genom väggar på den här våningen */
export function stairPassOpenings(house: House, floor: Floor): Opening[] {
  const below = floorBelow(house, floor);
  const stairs = below?.stairs ?? [];
  if (!below || !stairs.length) return [];
  const f2f = floorToFloor(below);
  const holes = stairs.map((s) => ({ id: s.id, poly: stairGeometry(s, f2f).outline }));
  const out: Opening[] = [];
  for (const w of floor.walls) {
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const own = floor.openings.filter((o) => o.wallId === w.id);
    for (const h of holes) {
      insideIntervals(w, h.poly).forEach(([s0, s1], i) => {
        if (s1 - s0 < 100) return;
        // Har man själv redan lagt en öppning här behövs ingen automatisk
        if (own.some((o) => o.offset - o.width / 2 < s1 - 1 && o.offset + o.width / 2 > s0 + 1)) return;
        // Räcken och öppna sidor tas bort helt; vanliga väggar får en öppning med ett överstycke, som en dörröppning
        const full = w.kind === 'racke' || w.kind === 'oppen';
        const height = full ? w.height : Math.min(w.height, Math.max(2100, w.height - 200));
        out.push({
          id: `${STAIR_PASS_PREFIX}${h.id}:${w.id}:${i}`,
          wallId: w.id,
          kind: 'oppning',
          offset: (s0 + s1) / 2,
          width: Math.min(L, s1 - s0),
          height,
          sill: 0,
          swing: 1,
          hingeAtStart: true,
        });
      });
    }
  }
  return out;
}

const cache = new WeakMap<House, WeakMap<Floor, Floor>>();

/**
 * Våningen med trappornas automatiska öppningar tillagda (samma objekt om det inte finns några).
 * Används av 3D, ritningar, stomme och gå-läget – inte av redigeringen, så de sparas aldrig.
 */
export function withStairOpenings(house: House, floor: Floor): Floor {
  let m = cache.get(house);
  if (!m) cache.set(house, (m = new WeakMap()));
  const hit = m.get(floor);
  if (hit) return hit;
  const extra = [...stairPassOpenings(house, floor), ...windowPassOpenings(house, floor, floorBelow(house, floor))];
  const res = extra.length ? { ...floor, openings: [...floor.openings, ...extra] } : floor;
  m.set(floor, res);
  return res;
}

/** Hela huset med automatiska öppningar på alla våningar */
export function houseWithStairOpenings(house: House): House {
  const floors = house.floors.map((f) => withStairOpenings(house, f));
  return floors.every((f, i) => f === house.floors[i]) ? house : { ...house, floors };
}

/**
 * Stolparnas lägen (mm från a) för en öppen sida: jämnt fördelade, men inga stolpar i glappen –
 * i stället en stolpe på var sida om varje glapp.
 */
export function openSidePosts(L: number, gaps: [number, number][] = []): number[] {
  const n = openSideSpans(L);
  const pos: number[] = [];
  for (let i = 0; i <= n; i++) pos.push(Math.min(L - 58, Math.max(58, (L * i) / n)));
  const inGap = (s: number) => gaps.some(([g0, g1]) => s + 58 > g0 && s - 58 < g1);
  // Hörnstolparna i ändarna står kvar så länge glappet inte täcker dem helt (de bär bärlinan)
  const covered = (s: number) => gaps.some(([g0, g1]) => g0 <= s - 58 && g1 >= s + 58);
  const out = pos.filter((s, i) => ((i === 0 || i === n) ? !covered(s) : !inGap(s)));
  for (const [g0, g1] of gaps) for (const s of [g0 - 58, g1 + 58]) if (s >= 58 - 1 && s <= L - 58 + 1 && !inGap(s) && !out.some((x) => Math.abs(x - s) < 300)) out.push(s);
  return out.sort((a, b) => a - b);
}

/** Delar av en vägg (mm från a) som blir kvar mellan glappen */
export function solidSpans(L: number, gaps: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let s = 0;
  for (const [g0, g1] of gaps) {
    if (g0 > s + 1) out.push([s, Math.min(g0, L)]);
    s = Math.max(s, g1);
  }
  if (L > s + 1) out.push([s, L]);
  return out.filter(([a, b]) => b - a > 60);
}
