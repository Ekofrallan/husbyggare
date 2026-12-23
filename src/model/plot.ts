// Tomten: tomtgränsen, husets avstånd till gränserna och byggd yta mot vad detaljplanen tillåter.
// Avstånden mäts från väggarnas utsida (fasadliv) eller balkongens kant.
import { builtBalconies } from './balcony';
import { dist, pointInPolygon, polygonArea, projectOnSegment } from './geometry';
import { buildingFootprint } from './rooms';
import type { House, Plot, Point } from './types';

/** Vanligt minsta avstånd till tomtgräns enligt plan- och bygglagen (4,5 m) */
export const DEFAULT_MIN_DIST = 4500;

export const minDistOf = (p: Plot) => p.minDist ?? DEFAULT_MIN_DIST;

/** Tomtgränsen som en giltig polygon, annars null */
export function plotPoly(house: House): Point[] | null {
  const pts = house.plot?.pts;
  return pts && pts.length >= 3 ? pts : null;
}

/** Tomtens area (mm²) */
export const plotArea = (pts: Point[]) => Math.abs(polygonArea(pts));

export interface Footprint {
  /** Ytterkonturer från alla våningar ovan mark */
  outer: Point[][];
  /** Innergårdar (ingen byggd yta) */
  holes: Point[][];
}

const fpCache = new WeakMap<House, Footprint>();

/** Husets fotavtryck sett uppifrån: alla våningar i och ovan mark */
export function houseFootprint(house: House): Footprint {
  const hit = fpCache.get(house);
  if (hit) return hit;
  const outer: Point[][] = [];
  const holes: Point[][] = [];
  for (const f of house.floors) {
    if (f.level < 0) continue;
    const fp = buildingFootprint(f);
    outer.push(...fp.outer);
    holes.push(...fp.holes);
  }
  const res = { outer, holes };
  fpCache.set(house, res);
  return res;
}

const areaCache = new WeakMap<House, number>();

/**
 * Byggnadsarea (BYA, mm²): ytan huset tar på marken, sett uppifrån. Våningar som sticker ut räknas
 * med. Räknas i ett rutnät på 5 cm så att överlappande våningar bara räknas en gång.
 */
export function builtArea(house: House): number {
  const hit = areaCache.get(house);
  if (hit !== undefined) return hit;
  const fp = houseFootprint(house);
  // Balkonger räknas med: de påverkar hur marken under kan användas
  const polys = [...fp.outer, ...builtBalconies(house).map((x) => x.poly as Point[])];
  const all = polys.flat();
  let res = 0;
  if (all.length) {
    const G = 50;
    const minY = Math.min(...all.map((p) => p.y)), maxY = Math.max(...all.map((p) => p.y));
    // Varje rad: skärningspunkter med varje polygon ger sträckor; slå ihop sträckorna i raden
    for (let y = minY + G / 2; y < maxY; y += G) {
      const spans: [number, number][] = [];
      for (const poly of polys) spans.push(...rowSpans(poly, y));
      const holeSpans: [number, number][] = [];
      for (const poly of fp.holes) holeSpans.push(...rowSpans(poly, y));
      res += (spanLength(merge(spans)) - spanOverlap(merge(spans), merge(holeSpans))) * G;
    }
  }
  areaCache.set(house, res);
  return res;
}

function rowSpans(poly: Point[], y: number): [number, number][] {
  const xs: number[] = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
  }
  xs.sort((p, q) => p - q);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]]);
  return out;
}

function merge(spans: [number, number][]): [number, number][] {
  const s = spans.slice().sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const sp of s) {
    const last = out[out.length - 1];
    if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1]);
    else out.push([sp[0], sp[1]]);
  }
  return out;
}

const spanLength = (s: [number, number][]) => s.reduce((a, [p, q]) => a + q - p, 0);

function spanOverlap(a: [number, number][], b: [number, number][]) {
  let s = 0;
  for (const [p, q] of a) for (const [r, t] of b) s += Math.max(0, Math.min(q, t) - Math.max(p, r));
  return s;
}

export interface SideDist {
  /** Tomtgränsens sida: från pts[index] till pts[index + 1] */
  index: number;
  a: Point;
  b: Point;
  /** Sidans längd (mm) */
  length: number;
  /** Kortaste avstånd från huset till sidan (mm) */
  d: number;
  /** Närmaste punkt på huset och på gränsen */
  from: Point;
  to: Point;
  /** Närmare än minsta avståndet */
  tooClose: boolean;
}

export interface PlotCheck {
  pts: Point[];
  /** Tomtens area (mm²) */
  area: number;
  /** Byggnadsarea (mm²) */
  bya: number;
  /** BYA i procent av tomtarean */
  pct: number;
  /** Största tillåtna byggnadsarea (mm²) enligt detaljplanen, om den är angiven */
  maxBya: number | null;
  minDist: number;
  sides: SideDist[];
  /** Delar av huset som står utanför tomten */
  outside: boolean;
  /** Huset saknar väggar */
  empty: boolean;
}

const checkCache = new WeakMap<House, PlotCheck | null>();

/** Allt om tomten på en gång, null om ingen tomtgräns är ritad */
export function plotCheck(house: House): PlotCheck | null {
  const hit = checkCache.get(house);
  if (hit !== undefined) return hit;
  const res = compute(house);
  checkCache.set(house, res);
  return res;
}

function compute(house: House): PlotCheck | null {
  const pts = plotPoly(house);
  const plot = house.plot;
  if (!pts || !plot) return null;
  // Avstånden mäts från fasaden eller balkongens kant, det som är närmast
  const parts = [...houseFootprint(house).outer, ...builtBalconies(house).map((x) => x.poly as Point[])];
  const hp = parts.flat();
  const area = plotArea(pts);
  const bya = builtArea(house);
  const minDist = minDistOf(plot);
  const maxBya =
    plot.maxBya != null ? plot.maxBya * 1e6 : plot.maxPct != null ? (area * plot.maxPct) / 100 : null;
  const sides: SideDist[] = pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length];
    let best = { d: Infinity, from: a, to: a };
    for (const p of hp) {
      const pr = projectOnSegment(p, a, b);
      if (pr.dist < best.d) best = { d: pr.dist, from: p, to: pr.point };
    }
    // Gränsens hörn mot husets väggar (när ett hörn i gränsen pekar in mot huset)
    for (const poly of parts)
      for (let k = 0; k < poly.length; k++) {
        const c = poly[k], e = poly[(k + 1) % poly.length];
        for (const q of [a, b]) {
          const pr = projectOnSegment(q, c, e);
          if (pr.dist < best.d) best = { d: pr.dist, from: pr.point, to: q };
        }
      }
    return { index: i, a, b, length: dist(a, b), ...best, tooClose: hp.length > 0 && best.d < minDist - 0.5 };
  });
  return {
    pts,
    area,
    bya,
    pct: area > 0 ? (bya / area) * 100 : 0,
    maxBya,
    minDist,
    sides,
    outside: hp.some((p) => !pointInPolygon(p, pts)),
    empty: hp.length === 0,
  };
}

/** Varningar om tomten, i klartext */
export function plotWarnings(house: House): string[] {
  const c = plotCheck(house);
  if (!c || c.empty) return [];
  const out: string[] = [];
  const m = (mm: number) => (mm / 1000).toFixed(1).replace('.', ',') + ' m';
  if (c.outside) out.push('Huset står delvis utanför tomtgränsen.');
  const close = c.sides.filter((s) => s.tooClose);
  if (close.length && !c.outside)
    out.push(
      `Huset står ${m(Math.min(...close.map((s) => s.d)))} från tomtgränsen, närmare än ${m(c.minDist)}. Det kräver oftast grannens medgivande och bygglov även där det annars inte behövs.`,
    );
  if (c.maxBya != null && c.bya > c.maxBya + 1)
    out.push(`Byggnadsarean ${(c.bya / 1e6).toFixed(0)} m² är större än detaljplanens ${(c.maxBya / 1e6).toFixed(0)} m².`);
  return out;
}

/** Vrid tomtgränsen runt sin mittpunkt (grader medurs) */
export function rotatePlot(pts: Point[], deg: number): Point[] {
  const c = { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
  const r = (deg * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r);
  return pts.map((p) => {
    const dx = p.x - c.x, dy = p.y - c.y;
    return { x: Math.round(c.x + dx * co - dy * si), y: Math.round(c.y + dx * si + dy * co) };
  });
}

/** En rektangulär tomt med huset i mitten */
export function rectPlot(house: House, w: number, d: number): Point[] {
  const hp = houseFootprint(house).outer.flat();
  const cx = hp.length ? (Math.min(...hp.map((p) => p.x)) + Math.max(...hp.map((p) => p.x))) / 2 : 0;
  const cy = hp.length ? (Math.min(...hp.map((p) => p.y)) + Math.max(...hp.map((p) => p.y))) / 2 : 0;
  const r = (v: number) => Math.round(v / 100) * 100;
  return [
    { x: r(cx - w / 2), y: r(cy - d / 2) },
    { x: r(cx + w / 2), y: r(cy - d / 2) },
    { x: r(cx + w / 2), y: r(cy + d / 2) },
    { x: r(cx - w / 2), y: r(cy + d / 2) },
  ];
}
