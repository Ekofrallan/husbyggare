// Marken runt huset: var gräset ska bort (över källaren och där en källartrappa går ner)
// och stödmurar runt en utvändig nedgång till källaren.
import { dist, dot, normalize, pointInPolygon, sub } from './geometry';
import { floorElevations, floorToFloor, sortedFloors, stairGeometry } from './levels';
import { buildingFootprint } from './rooms';
import type { House, Point } from './types';

/** En stödmur längs en utvändig källartrappa */
export interface GroundWall {
  a: Point;
  b: Point;
  /** Utåt från trappan */
  out: Point;
  z0: number;
  z1: number;
}

export interface GroundCut {
  /** Källarnas yttre konturer (marken ligger inte där) */
  cellars: Point[][];
  /** Trappor som går ner till källaren: konvexa delar som ska bort ur marken */
  stairs: Point[][];
  walls: GroundWall[];
}

/** Stödmurens tjocklek och hur högt den sticker upp över marken */
export const GROUND_WALL = { thickness: 150, above: 100 };

export function groundCut(house: House): GroundCut {
  const elev = floorElevations(house);
  const below = sortedFloors(house).filter((f) => (elev.get(f.id) ?? 0) < -100);
  const cellars = below.flatMap((f) => buildingFootprint(f).outer);
  const inCellar = (p: Point) => cellars.some((c) => pointInPolygon(p, c));
  const stairs: Point[][] = [];
  const walls: GroundWall[] = [];
  for (const f of below) {
    const e = elev.get(f.id) ?? 0;
    for (const st of f.stairs ?? []) {
      const g = stairGeometry(st, floorToFloor(f));
      // Bara trappor som ligger (delvis) utanför källaren – inne i källaren är marken redan borta
      if (g.outline.every((p) => inCellar(p))) continue;
      stairs.push(...g.parts);
      // Stödmurar längs trappans kanter utanför källaren, men inte i den övre änden där man går ner
      const n = g.outline.length;
      const area = g.outline.reduce((s, p, i) => s + p.x * g.outline[(i + 1) % n].y - g.outline[(i + 1) % n].x * p.y, 0);
      const topDir = normalize(g.topDir);
      for (let i = 0; i < n; i++) {
        const a = g.outline[i];
        const b = g.outline[(i + 1) % n];
        const L = dist(a, b);
        if (L < 50) continue;
        const d = normalize(sub(b, a));
        // Utåt från konturen (konturen kan gå åt båda hållen)
        const out = area > 0 ? { x: d.y, y: -d.x } : { x: -d.y, y: d.x };
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        // Mot källarväggen (konturen går i väggarnas mitt, så titta en väggtjocklek ut)
        if (inCellar({ x: m.x + out.x * 320, y: m.y + out.y * 320 })) continue;
        // Den övre änden: kanten tvärs gångriktningen, ute vid trappans översta steg
        if (Math.abs(dot(d, topDir)) < 0.2 && dot(out, topDir) > 0.8 && dist(m, g.top) < st.width) continue;
        walls.push({ a, b, out, z0: e, z1: GROUND_WALL.above });
      }
    }
  }
  return { cellars, stairs, walls };
}

/** Ligger punkten i marken (inte över källaren eller i en nedgång)? */
export function onGround(cut: GroundCut, p: Point) {
  return !cut.cellars.some((c) => pointInPolygon(p, c)) && !cut.stairs.some((c) => pointInPolygon(p, c));
}
