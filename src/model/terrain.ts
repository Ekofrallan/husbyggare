// Markens lutning. Huset och uppfarterna står på en plan yta, och utanför den lutar marken åt ett håll.
// Lutningen planar ut igen en bit bort, så att marken inte fortsätter upp eller ner i all oändlighet.
import { pavingShape } from './paving';
import { buildingFootprint } from './rooms';
import type { House, Point } from './types';

/** Lutningens riktningar (grader medurs från uppåt i ritningen) – dit marken sluttar ner */
export const SLOPE_DIRS: { deg: number; label: string }[] = [
  { deg: 0, label: 'uppåt i ritningen' },
  { deg: 45, label: 'uppåt höger' },
  { deg: 90, label: 'åt höger' },
  { deg: 135, label: 'nedåt höger' },
  { deg: 180, label: 'nedåt i ritningen' },
  { deg: 225, label: 'nedåt vänster' },
  { deg: 270, label: 'åt vänster' },
  { deg: 315, label: 'uppåt vänster' },
];

/** Plan yta så här långt utanför huset och uppfarterna */
const MARGIN = 2000;
/** Mjuk övergång, full lutning fram till END och sedan planar det ut under FADE */
const SOFT = 3000, END = 40000, FADE = 20000;

export interface Terrain {
  /** Riktningen nedför (enhetsvektor i planen) */
  u: Point;
  /** Lutning (0,05 = 5 %) */
  k: number;
  /** Den plana ytans början och slut längs u */
  t0: number;
  t1: number;
  /** Markens höjd (mm) i en punkt, 0 på den plana ytan */
  at: (p: Point) => number;
  /** Höjdändring per mm nedför i en punkt (≤ 0) */
  grade: (p: Point) => number;
  /** Var längs u ytan behöver delas för att följa kurvan */
  breaks: number[];
}

const fall = (x: number) => {
  if (x <= 0) return 0;
  if (x < SOFT) return (x * x) / (2 * SOFT);
  if (x < END) return x - SOFT / 2;
  const y = Math.min(x - END, FADE);
  return END - SOFT / 2 + y - (y * y) / (2 * FADE);
};
const rate = (x: number) => (x <= 0 ? 0 : x < SOFT ? x / SOFT : x < END ? 1 : Math.max(0, 1 - (x - END) / FADE));

const cache = new WeakMap<House, Terrain | null>();

/** Markens lutning, null = plan mark */
export function terrain(house: House): Terrain | null {
  const hit = cache.get(house);
  if (hit !== undefined) return hit;
  const t = compute(house);
  cache.set(house, t);
  return t;
}

function compute(house: House): Terrain | null {
  const s = house.slope;
  if (!s || !s.pct) return null;
  const pts = house.floors.flatMap((f) => [...buildingFootprint(f).outer.flat(), ...(f.paving ?? []).flatMap((p) => pavingShape(p).outer)]);
  if (!pts.length) return null;
  const r = (s.dir * Math.PI) / 180;
  const u = { x: Math.sin(r), y: -Math.cos(r) };
  const ts = pts.map((p) => p.x * u.x + p.y * u.y);
  const t0 = Math.min(...ts) - MARGIN, t1 = Math.max(...ts) + MARGIN;
  const k = s.pct / 100;
  const along = (p: Point) => p.x * u.x + p.y * u.y;
  const steps = [0, 500, 1000, 1500, 2000, 2500, SOFT, END, ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => END + (FADE * i) / 8)];
  return {
    u,
    k,
    t0,
    t1,
    at: (p) => k * (fall(t0 - along(p)) - fall(along(p) - t1)),
    grade: (p) => -k * (rate(t0 - along(p)) + rate(along(p) - t1)),
    breaks: [...steps.map((x) => t0 - x), ...steps.map((x) => t1 + x)],
  };
}
