// Fönster som går över flera våningar: ett fönster som är högre än väggen (bröstning + höjd > vägghöjd)
// fortsätter upp genom bjälklaget till väggen rakt ovanför på nästa våning. Där får väggen en automatisk
// öppning (sparas inte), och bjälklaget får en växel eller ett öppet schakt längs fönstret.
import { add, cross, leftNormal, mul, pointInPolygon, projectOnSegment } from './geometry';
import { floorAbove, floorToFloor } from './levels';
import { wallDir, wallLength } from './ops';
import { buildingFootprint, detectRooms } from './rooms';
import type { Floor, House, Opening, Point, Wall } from './types';

/** Id-prefix för den automatiska fortsättningen på våningen ovanför */
export const WINDOW_PASS_PREFIX = 'fonstergenomgang:';
export const isWindowPass = (o: Opening) => o.id.startsWith(WINDOW_PASS_PREFIX);

/** Hur bjälklaget löses vid fönstret */
export type FloorCut = 'vaxel' | 'schakt';
export const FLOOR_CUT_LABEL: Record<FloorCut, string> = {
  vaxel: 'Golvet går fram till fönstret (växel i bjälklaget)',
  schakt: 'Öppet schakt längs fönstret (golvet hålls borta)',
};
/** Standarddjup för ett öppet schakt, mätt från väggens insida */
export const VOID_DEPTH = 900;

/** Är fönstret högre än sin vägg, så att det går upp genom bjälklaget? */
export const isTallWindow = (o: Opening, w: Wall | undefined) => !!w && o.kind === 'fonster' && !o.shape && o.sill + o.height > w.height + 1;

export interface TallWindow {
  o: Opening;
  wall: Wall;
  above: Floor | null;
  /** Fönstrets överkant räknat från golvet på våningen där det är ritat (mm) */
  top: number;
  /** Väggen rakt ovanför och var fönstrets mitt hamnar på den (mm från dess a) */
  upperWall: Wall | null;
  upperOffset: number;
  /** Höjd på delen som syns på våningen ovanför (från golvet där), 0 om fönstret slutar i bjälklaget */
  upperHeight: number;
  cut: FloorCut;
  /** Schaktets djup från väggens insida (0 för växel) */
  depth: number;
  /** Rummet ovanför är redan ett luftrum – golvet är borta ändå */
  luftrum: boolean;
  /** Område i planen där bjälklaget tas bort (genom väggen och ev. schaktet) */
  strip: Point[];
  /** Hål i golvet på våningen ovanför (bara för schakt) */
  void: Point[] | null;
  /** Väggbitar bredvid fönstret (mm) – för varningen om en försvagad vägg */
  sideWall: [number, number];
  warnings: string[];
}

/** Väggen på våningen ovanför som ligger i samma linje och täcker fönstrets bredd */
function wallAbove(above: Floor, w: Wall, s0: number, s1: number): { wall: Wall; offset: number } | null {
  const u = wallDir(w);
  const p0 = add(w.a, mul(u, s0));
  const p1 = add(w.a, mul(u, s1));
  let best: { wall: Wall; offset: number; d: number } | null = null;
  for (const w2 of above.walls) {
    if (w2.kind === 'racke' || w2.kind === 'oppen') continue;
    const u2 = wallDir(w2);
    if (Math.abs(cross(u, u2)) > 0.01) continue;
    const a = projectOnSegment(p0, w2.a, w2.b);
    const b = projectOnSegment(p1, w2.a, w2.b);
    // Samma linje (inom halva väggtjockleken) och fönstret ryms på väggen
    const d = Math.max(a.dist, b.dist);
    if (d > Math.max(60, w2.thickness / 2) || a.t < -1e-3 || a.t > 1 + 1e-3 || b.t < -1e-3 || b.t > 1 + 1e-3) continue;
    if (best && d >= best.d) continue;
    const L2 = wallLength(w2);
    best = { wall: w2, offset: ((a.t + b.t) / 2) * L2, d };
  }
  return best ? { wall: best.wall, offset: best.offset } : null;
}

const cache = new WeakMap<House, WeakMap<Floor, TallWindow[]>>();

/** Alla fönster på våningen som går upp genom bjälklaget till våningen ovanför */
export function tallWindows(house: House, floor: Floor): TallWindow[] {
  let m = cache.get(house);
  if (!m) cache.set(house, (m = new WeakMap()));
  const hit = m.get(floor);
  if (hit) return hit;
  const out: TallWindow[] = [];
  const above = floorAbove(house, floor);
  const f2f = floorToFloor(floor);
  const fp = buildingFootprint(floor).outer;
  const roomsAbove = above ? detectRooms(above) : [];
  for (const o of floor.openings) {
    const w = floor.walls.find((x) => x.id === o.wallId);
    if (!w || !isTallWindow(o, w)) continue;
    const warnings: string[] = [];
    const top = o.sill + o.height;
    const L = wallLength(w);
    const s0 = o.offset - o.width / 2;
    const s1 = o.offset + o.width / 2;
    const u = wallDir(w);
    const mid = add(w.a, mul(u, o.offset));
    // Normalen in mot huset (mot rummet om väggen är en innervägg)
    let n = leftNormal(u);
    const probe = add(mid, mul(n, w.thickness / 2 + 150));
    if (!fp.some((poly) => pointInPolygon(probe, poly))) n = mul(n, -1);
    const cut: FloorCut = o.floorCut ?? 'vaxel';
    // Väggbitarna bredvid fönstret: till väggens ände eller närmaste öppning
    const others = floor.openings.filter((x) => x.wallId === w.id && x.id !== o.id);
    const left = Math.min(s0, ...others.filter((x) => x.offset < o.offset).map((x) => s0 - (x.offset + x.width / 2)));
    const right = Math.min(L - s1, ...others.filter((x) => x.offset > o.offset).map((x) => x.offset - x.width / 2 - s1));

    let upperWall: Wall | null = null;
    let upperOffset = 0;
    let upperHeight = 0;
    let luftrum = false;
    if (!above) {
      warnings.push(`Fönstret är ${top} mm högt räknat från golvet men väggen bara ${w.height} mm, och det finns ingen våning ovanför. Gör fönstret lägre.`);
    } else {
      const inAbove = add(mid, mul(n, w.thickness / 2 + 300));
      luftrum = roomsAbove.some((r) => r.type === 'luftrum' && pointInPolygon(inAbove, r.inner));
      const wa = wallAbove(above, w, s0, s1);
      if (!wa) warnings.push(`Det finns ingen vägg rakt ovanför fönstret på ${above.name} som det kan fortsätta upp i.`);
      else {
        upperWall = wa.wall;
        upperOffset = wa.offset;
        upperHeight = Math.min(top - f2f, wa.wall.height - 100);
        if (top - f2f < 150) {
          upperHeight = 0;
          warnings.push(`Fönstret slutar inne i bjälklaget. Gör det minst ${f2f - o.sill + 300} mm högt så att det fortsätter upp på ${above.name}, eller högst ${w.height - o.sill} mm så att det ryms i väggen.`);
        } else if (top - f2f > wa.wall.height - 100)
          warnings.push(`Fönstret går ända upp i taket på ${above.name} – det har kortats så att det slutar 10 cm under väggens överkant.`);
        const own = above.openings.filter((x) => x.wallId === wa.wall.id && !isWindowPass(x) && !x.id.startsWith('trappgenomgang:'));
        if (upperHeight > 0 && own.some((x) => Math.abs(x.offset - upperOffset) < (x.width + o.width) / 2))
          warnings.push(`Fönstret krockar med en dörr eller ett fönster i väggen ovanför på ${above.name}.`);
      }
      if (Math.min(left, right) < 400)
        warnings.push(
          `Väggen bredvid fönstret blir bara ${Math.round(Math.max(0, Math.min(left, right)) / 10)} cm bred, och den ska bära bjälklaget och väggen ovanför över två våningar. Flytta fönstret eller låt konstruktör räkna på en stålpelare.`,
        );
    }
    const depth = cut === 'schakt' && !luftrum ? Math.max(300, o.voidDepth ?? VOID_DEPTH) : 0;
    const P = (s: number, k: number) => add(add(w.a, mul(u, s)), mul(n, k));
    const strip = [P(s0, -w.thickness / 2 - 50), P(s1, -w.thickness / 2 - 50), P(s1, w.thickness / 2 + depth), P(s0, w.thickness / 2 + depth)];
    const voidPoly = depth > 0 ? [P(s0, w.thickness / 2 - 1), P(s1, w.thickness / 2 - 1), P(s1, w.thickness / 2 + depth), P(s0, w.thickness / 2 + depth)] : null;
    out.push({ o, wall: w, above, top, upperWall, upperOffset, upperHeight, cut, depth, luftrum, strip, void: voidPoly, sideWall: [left, right], warnings });
  }
  m.set(floor, out);
  return out;
}

/** Fortsättningarna (automatiska öppningar) på den här våningen, från höga fönster på våningen under */
export function windowPassOpenings(house: House, floor: Floor, below: Floor | null): Opening[] {
  if (!below) return [];
  return tallWindows(house, below)
    .filter((t) => t.upperWall && t.upperHeight > 0 && floor.walls.includes(t.upperWall))
    .map((t) => ({
      id: `${WINDOW_PASS_PREFIX}${t.o.id}`,
      wallId: t.upperWall!.id,
      kind: 'fonster' as const,
      offset: t.upperOffset,
      width: t.o.width,
      height: t.upperHeight,
      sill: 0,
      swing: 1 as const,
      hingeAtStart: true,
      sashes: t.o.sashes,
      bars: t.o.bars,
      fullSill: t.o.sill - floorToFloor(below),
      fullHeight: t.o.height,
    }));
}

/** Räcken runt schakten på våningen ovanför (de tre sidor som inte ligger mot väggen) */
export function voidRailings(house: House, below: Floor | null): Wall[] {
  return windowVoids(house, below).flatMap((v, i) =>
    [1, 2, 3].map((k) => ({
      id: `schakträcke:${i}:${k}`,
      a: v[k],
      b: v[(k + 1) % 4],
      kind: 'racke' as const,
      thickness: 50,
      height: 1100,
      bearing: false,
    })),
  );
}

/** Hål i golvet på våningen (schakt längs höga fönster från våningen under) */
export function windowVoids(house: House, below: Floor | null): Point[][] {
  return below ? tallWindows(house, below).flatMap((t) => (t.void ? [t.void] : [])) : [];
}
