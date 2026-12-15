// Markens lutning. Den befintliga marken är ett plan som sluttar åt ett håll. Huset och uppfarterna står
// på en plan yta som har schaktats ur backen uppför och fyllts upp nedför, med slänter (1:2) ut mot den
// befintliga marken. Med suterräng ligger marken lägre på dalsidan, så att källaren är öppen dit, och
// sluttar längs husets gavlar. Långt bort planar marken ut, så att den inte fortsätter upp eller ner i
// all oändlighet. Höjderna är i mm med entréplanets golv = 0.
import { floorElevations, sortedFloors } from './levels';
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
/** Slänternas lutning: 1:2 (50 %) – går att klippa gräs på */
export const SLANT = 0.5;
/** Befintlig mark: full lutning fram till END från huset, sedan planar den ut under FADE */
const END = 40000, FADE = 20000;

export interface Terrain {
  /** Riktningen nedför (enhetsvektor i planen) */
  u: Point;
  /** Lutning (0,05 = 5 %) */
  k: number;
  /** Den plana ytans början och slut längs u */
  t0: number;
  t1: number;
  /** Husets ytterkanter längs u (uppför och nedför) */
  ta: number;
  tb: number;
  /** Den nya markens höjd (mm) i en punkt */
  at: (p: Point) => number;
  /** Den befintliga markens höjd (mm) i en punkt */
  natural: (p: Point) => number;
  /** Höjd längs u (samma för hela tvärsnittet) – ny och befintlig mark */
  profile: (t: number) => number;
  naturalAt: (t: number) => number;
  /** Höjdändring per mm nedför i en punkt */
  grade: (p: Point) => number;
  /** Var längs u ytan behöver delas för att följa kurvan */
  breaks: number[];
  /** Suterräng: marken ligger på källarens golvnivå på dalsidan */
  suterrang: boolean;
  /** Markens höjd vid huset uppför och nedför */
  zUp: number;
  zLow: number;
  /** Den plana ytans bredd tvärs lutningen (mm), för mängderna */
  width: number;
  /** Var den nya marken möter den befintliga (längs u), uppför och nedför */
  meetUp: number;
  meetDown: number;
}

/** Den befintliga markens fall från husets mitt: rakt fram till END, sedan planar den ut */
const F = (x: number) => {
  const a = Math.abs(x);
  const y = a < END ? a : END + Math.min(a - END, FADE) - Math.min(a - END, FADE) ** 2 / (2 * FADE);
  return Math.sign(x) * y;
};

const cache = new WeakMap<House, Terrain | null>();

/** Markens lutning, null = plan mark */
export function terrain(house: House): Terrain | null {
  const hit = cache.get(house);
  if (hit !== undefined) return hit;
  const t = compute(house);
  cache.set(house, t);
  return t;
}

/** Har huset en våning under mark (källare) som kan bli suterräng? */
export function lowestBelow(house: House): number | null {
  const elev = floorElevations(house);
  const low = sortedFloors(house).find((f) => f.walls.length && (elev.get(f.id) ?? 0) < -100);
  return low ? (elev.get(low.id) ?? 0) : null;
}

function compute(house: House): Terrain | null {
  const s = house.slope;
  if (!s || !s.pct) return null;
  const r = (s.dir * Math.PI) / 180;
  const u = { x: Math.sin(r), y: -Math.cos(r) };
  const v = { x: -u.y, y: u.x };
  const along = (p: Point) => p.x * u.x + p.y * u.y;
  // Våningar som står på marken (inte en övervåning som sticker ut)
  const elev = floorElevations(house);
  const house0 = house.floors.filter((f) => (elev.get(f.id) ?? 0) <= 0).flatMap((f) => buildingFootprint(f).outer.flat());
  const pts = [...house.floors.flatMap((f) => buildingFootprint(f).outer.flat()), ...house.floors.flatMap((f) => (f.paving ?? []).flatMap((p) => pavingShape(p).outer))];
  if (!pts.length) return null;
  const ts = pts.map(along);
  const t0 = Math.min(...ts) - MARGIN, t1 = Math.max(...ts) + MARGIN;
  const low = s.mode === 'suterrang' ? lowestBelow(house) : null;
  const suterrang = low !== null;
  // Suterräng: marken når källarens golvnivå vid källarens egen vägg nedför
  const cellar = suterrang ? sortedFloors(house).filter((f) => (elev.get(f.id) ?? 0) === low).flatMap((f) => buildingFootprint(f).outer.flat()) : [];
  const hs = (cellar.length ? cellar : house0.length ? house0 : pts).map(along);
  const ta = Math.min(...hs), tb = Math.max(...hs);
  const cross = pts.map((p) => p.x * v.x + p.y * v.y);
  const width = Math.max(...cross) - Math.min(...cross) + 2 * MARGIN;
  const k = s.pct / 100;

  const zUp = 0;
  const zLow = suterrang ? low! : 0;
  const tc = (ta + tb) / 2;
  const lift = s.lift ?? 0;
  const naturalAt = (t: number) => (zUp + zLow) / 2 - lift - k * F(t - tc);
  const toward = (n: number, pad: number, d: number) => (n >= pad ? Math.min(n, pad + SLANT * d) : Math.max(n, pad - SLANT * d));
  const profile = (t: number) => {
    if (t < t0) return toward(naturalAt(t), zUp, t0 - t);
    if (t > t1) return toward(naturalAt(t), zLow, t - t1);
    if (t <= ta || tb - ta < 1) return t <= ta ? zUp : zLow;
    if (t >= tb) return zLow;
    return zUp + ((zLow - zUp) * (t - ta)) / (tb - ta);
  };
  // Var slänten möter den befintliga marken
  const meet = (from: number, dir: 1 | -1) => {
    let t = from;
    for (let i = 0; i < 4000; i++) {
      if (Math.abs(profile(t) - naturalAt(t)) < 1) return t;
      t += dir * 25;
    }
    return t;
  };
  const meetUp = meet(t0, -1);
  const meetDown = meet(t1, 1);
  const steps = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => END + (FADE * i) / 8);
  const breaks = [t0, t1, ta, tb, meetUp, meetDown, ...steps.map((x) => tc - x), ...steps.map((x) => tc + x)];
  return {
    u, k, t0, t1, ta, tb,
    at: (p) => profile(along(p)),
    natural: (p) => naturalAt(along(p)),
    profile,
    naturalAt,
    grade: (p) => {
      const t = along(p);
      return (profile(t + 1) - profile(t - 1)) / 2;
    },
    breaks,
    suterrang,
    zUp,
    zLow,
    width,
    meetUp,
    meetDown,
  };
}

export interface Earthworks {
  /** m³ befintlig mark som grävs bort och som fylls på (utanför källarens schakt) */
  cut: number;
  fill: number;
  /** Slänternas yta (m²) */
  slopeArea: number;
  /** Djupaste schakt och högsta fyllning (mm) vid den plana ytans kant */
  maxCut: number;
  maxFill: number;
  /** Släntens längd uppför och nedför (mm) */
  slantUp: number;
  slantDown: number;
}

/** Hur mycket jord som ska grävas bort och fyllas på för att göra den plana ytan och slänterna */
export function earthworks(T: Terrain): Earthworks {
  let cut = 0, fill = 0, maxCut = 0, maxFill = 0;
  const step = 50;
  for (let t = T.meetUp - step; t <= T.meetDown + step; t += step) {
    const d = T.profile(t + step / 2) - T.naturalAt(t + step / 2);
    if (d > 0) fill += d * step;
    else cut -= d * step;
    if (t >= T.t0 - step && t <= T.t1 + step) {
      maxFill = Math.max(maxFill, d);
      maxCut = Math.max(maxCut, -d);
    }
  }
  const slantUp = T.t0 - T.meetUp;
  const slantDown = T.meetDown - T.t1;
  const W = T.width;
  return {
    cut: (cut * W) / 1e9,
    fill: (fill * W) / 1e9,
    slopeArea: ((slantUp + slantDown) * Math.hypot(1, SLANT) * W) / 1e6,
    maxCut,
    maxFill,
    slantUp,
    slantDown,
  };
}
