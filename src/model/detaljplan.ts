// Detaljplanens bestämmelser om höjd, takvinkel, antal våningar och prickmark (mark som inte får
// förses med byggnad). Höjderna räknas från medelmarknivån: marken invid husets hörn i snitt.
import { pointInPolygon, segmentIntersection } from './geometry';
import { floorElevations } from './levels';
import { houseFootprint, plotPoly } from './plot';
import { roofModel, roofSettings } from './roof';
import { chimneys } from './chimney';
import { terrain } from './terrain';
import type { House, Point } from './types';

export interface Heights {
  /** Medelmarknivån (mm i husets höjdsystem, entréplanets golv = 0) */
  ground: number;
  /** Nockhöjd: takets högsta punkt över medelmarknivån (mm) */
  nock: number;
  /** Totalhöjd: högsta punkten inklusive skorsten (mm) */
  total: number;
  /** Var den högsta punkten finns */
  top: Point | null;
  /** Antal våningar ovan mark */
  floors: number;
  /** Takvinkel (grader), null för platt tak */
  pitch: number | null;
}

const hCache = new WeakMap<House, Heights | null>();

export function heights(house: House): Heights | null {
  const hit = hCache.get(house);
  if (hit !== undefined) return hit;
  const res = computeHeights(house);
  hCache.set(house, res);
  return res;
}

function computeHeights(house: House): Heights | null {
  const fp = houseFootprint(house).outer.flat();
  if (!fp.length) return null;
  const T = terrain(house);
  const ground = T ? fp.reduce((s, p) => s + T.at(p), 0) / fp.length : 0;
  const model = roofModel(house);
  let roofTop = -Infinity;
  let top: Point | null = null;
  for (const poly of model?.polys ?? [])
    for (const q of poly.pts)
      if (q.z > roofTop) {
        roofTop = q.z;
        top = { x: q.x, y: q.y };
      }
  if (!isFinite(roofTop)) {
    // Inget tak: översta väggarnas krön
    const el = floorElevations(house);
    for (const f of house.floors)
      for (const w of f.walls) {
        const z = (el.get(f.id) ?? 0) + w.height;
        if (z > roofTop) (roofTop = z), (top = w.a);
      }
  }
  let total = roofTop;
  for (const c of chimneys(house)) if (c.top > total) (total = c.top), (top = c.center);
  const s = roofSettings(house);
  const floors = house.floors.filter((f) => f.level >= 0 && f.walls.length).length;
  return { ground, nock: roofTop - ground, total: total - ground, top, floors, pitch: s.type === 'platt' ? null : s.pitch };
}

/** Prickmarkens ytor: remsor längs tomtgränsens sidor, klippta till tomten */
export function prickPolys(house: House): { side: number; depth: number; poly: Point[] }[] {
  const pts = plotPoly(house);
  const list = house.plot?.prick ?? [];
  if (!pts) return [];
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    area += a.x * b.y - a.y * b.x;
  }
  const inSign = area > 0 ? 1 : -1;
  const out: { side: number; depth: number; poly: Point[] }[] = [];
  for (const pr of list) {
    if (pr.side < 0 || pr.side >= pts.length || pr.depth <= 0) continue;
    const a = pts[pr.side], b = pts[(pr.side + 1) % pts.length];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1) continue;
    const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    const n = { x: -u.y * inSign, y: u.x * inSign }; // in mot tomten
    const a0 = { x: a.x - u.x * 2 * pr.depth, y: a.y - u.y * 2 * pr.depth };
    // Halvplanen: inåt från sidan, och inte djupare än depth
    let poly = pts.slice();
    poly = clipHalf(poly, a0, n, 0);
    poly = clipHalf(poly, { x: a0.x + n.x * pr.depth, y: a0.y + n.y * pr.depth }, { x: -n.x, y: -n.y }, 0);
    if (poly.length >= 3) out.push({ side: pr.side, depth: pr.depth, poly });
  }
  return out;
}

/** Behåll den del av polygonen där (p − o) · n ≥ 0 (Sutherland–Hodgman mot en linje) */
function clipHalf(poly: Point[], o: Point, n: Point, eps: number): Point[] {
  const side = (p: Point) => (p.x - o.x) * n.x + (p.y - o.y) * n.y - eps;
  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const sp = side(p), sq = side(q);
    if (sp >= 0) out.push(p);
    if (sp >= 0 !== sq >= 0) {
      const t = sp / (sp - sq);
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  }
  return out;
}

/** Överlappar två polygoner (någon kant korsar, eller den ena ligger i den andra)? */
function polysOverlap(A: Point[], B: Point[]): boolean {
  for (let i = 0; i < A.length; i++)
    for (let j = 0; j < B.length; j++) {
      const x = segmentIntersection(A[i], A[(i + 1) % A.length], B[j], B[(j + 1) % B.length]);
      if (x && x.t > 1e-6 && x.t < 1 - 1e-6 && x.u > 1e-6 && x.u < 1 - 1e-6) return true;
    }
  const inside = (P: Point[], Q: Point[]) => {
    const c = { x: P.reduce((s, p) => s + p.x, 0) / P.length, y: P.reduce((s, p) => s + p.y, 0) / P.length };
    return pointInPolygon(c, Q) || P.some((p) => pointInPolygon(p, Q));
  };
  return inside(A, B) || inside(B, A);
}

/** Sidor (index) där huset står på prickmarken */
export function onPrick(house: House): number[] {
  const fp = houseFootprint(house).outer;
  return prickPolys(house)
    .filter((p) => fp.some((f) => polysOverlap(f, p.poly)))
    .map((p) => p.side);
}

const m = (mm: number) => (mm / 1000).toFixed(1).replace('.', ',') + ' m';

/** Rader till situationsplanens textruta: husets höjd och vad detaljplanen tillåter */
export function planRuleLines(house: House): string[] {
  const h = heights(house);
  const p = house.plot;
  if (!h || !p) return [];
  const parts = [`nockhöjd ${m(h.nock)}${p.maxNock != null ? ` (högst ${m(p.maxNock)})` : ''}`];
  if (p.maxTotal != null || h.total > h.nock + 1) parts.push(`totalhöjd ${m(h.total)}${p.maxTotal != null ? ` (högst ${m(p.maxTotal)})` : ''}`);
  if (h.pitch != null) parts.push(`takvinkel ${h.pitch}°${p.pitchMin != null || p.pitchMax != null ? ` (${p.pitchMin ?? 0}–${p.pitchMax ?? 90}°)` : ''}`);
  if (p.prick?.length) parts.push('prickad mark får inte bebyggas');
  return ['Över medelmarknivån: ' + parts.join(' · ')];
}

/** Varningar om detaljplanens bestämmelser, i klartext */
export function planRuleWarnings(house: House): string[] {
  const plot = house.plot;
  if (!plot) return [];
  const h = heights(house);
  if (!h) return [];
  const out: string[] = [];
  if (plot.maxNock != null && h.nock > plot.maxNock + 1)
    out.push(`Nockhöjden är ca ${m(h.nock)} över medelmarknivån – detaljplanen tillåter ${m(plot.maxNock)}.`);
  if (plot.maxTotal != null && h.total > plot.maxTotal + 1)
    out.push(`Totalhöjden (högsta punkten${h.total > h.nock + 1 ? ', skorstenen' : ''}) är ca ${m(h.total)} – detaljplanen tillåter ${m(plot.maxTotal)}.`);
  if (h.pitch != null && plot.pitchMin != null && h.pitch < plot.pitchMin - 0.01)
    out.push(`Takvinkeln ${h.pitch}° är flackare än detaljplanens ${plot.pitchMin}°.`);
  if (h.pitch != null && plot.pitchMax != null && h.pitch > plot.pitchMax + 0.01)
    out.push(`Takvinkeln ${h.pitch}° är brantare än detaljplanens ${plot.pitchMax}°.`);
  if (h.pitch == null && plot.pitchMin != null && plot.pitchMin > 5)
    out.push(`Huset har platt tak, men detaljplanen kräver minst ${plot.pitchMin}° takvinkel.`);
  if (plot.maxFloors != null && h.floors > plot.maxFloors)
    out.push(`Huset har ${h.floors} våningar – detaljplanen tillåter ${plot.maxFloors}.`);
  const pr = onPrick(house);
  if (pr.length)
    out.push(`Huset står på prickmark (mark som inte får bebyggas) vid ${pr.length === 1 ? `sida ${pr[0] + 1}` : `sidorna ${pr.map((s) => s + 1).join(' och ')}`} av tomten.`);
  return out;
}
