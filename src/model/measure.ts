// Måttband: mät avståndet mellan två punkter i ritningen. Måtten sparas per våning tills man tar bort dem.
//
// Punkterna fäster mot det man vill mäta mellan: väggarnas färdiga ytor och hörn, kanter i dörr- och
// fönsteröppningar, möblernas och trappornas kanter och hörn. Från en första punkt fäster den andra gärna
// vinkelrätt mot en yta, så att "kortaste avståndet till väggen" blir rätt.
import { add, dist, mul, normalize, projectOnSegment, sub } from './geometry';
import { furnCorners } from './furniture';
import { stairGeometry } from './levels';
import { newId } from './ops';
import type { Floor, Measure, Point } from './types';

type Seg = { a: Point; b: Point };

export interface MeasureSnap {
  p: Point;
  /** Vad punkten fäste mot (för markören): hörn, yta, vinkelrätt eller fritt */
  kind: 'corner' | 'edge' | 'perp' | 'free';
}

/** Kanter och hörn att fästa mot på våningen */
export function measureTargets(floor: Floor, wallPolys: Map<string, Point[]>, f2f: number) {
  const segs: Seg[] = [];
  const pts: Point[] = [];
  const poly = (ps: Point[]) => {
    for (let i = 0; i < ps.length; i++) segs.push({ a: ps[i], b: ps[(i + 1) % ps.length] });
    pts.push(...ps);
  };
  for (const ps of wallPolys.values()) poly(ps);
  for (const f of floor.furniture ?? []) poly(furnCorners(f));
  for (const s of floor.stairs ?? []) poly(stairGeometry(s, f2f).corners);
  // Dörr- och fönsteröppningarnas kanter (smygen) på båda sidor av väggen
  for (const o of floor.openings) {
    const w = floor.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const u = normalize(sub(w.b, w.a));
    const n = { x: -u.y, y: u.x };
    for (const s of [-1, 1]) {
      const c = add(w.a, mul(u, o.offset + (s * o.width) / 2));
      pts.push(add(c, mul(n, w.thickness / 2)), add(c, mul(n, -w.thickness / 2)));
    }
  }
  return { segs, pts };
}

/**
 * Bästa punkten nära markören. tol = hur nära (mm) det måste vara för att fästa.
 * ortho: håll linjen vågrät eller lodrät från anchor (Shift).
 */
export function measureSnap(
  raw: Point,
  t: { segs: Seg[]; pts: Point[] },
  tol: number,
  anchor: Point | null,
  ortho = false,
): MeasureSnap {
  // Vågrätt eller lodrätt från första punkten: lås riktningen och fäst där linjen möter en kant
  if (anchor && ortho) {
    const horiz = Math.abs(raw.x - anchor.x) >= Math.abs(raw.y - anchor.y);
    const p0 = horiz ? { x: raw.x, y: anchor.y } : { x: anchor.x, y: raw.y };
    let best: Point | null = null;
    let bd = tol;
    for (const s of t.segs) {
      const hit = crossAxis(s, anchor, horiz);
      if (!hit) continue;
      const d = dist(hit, p0);
      if (d < bd) {
        bd = d;
        best = hit;
      }
    }
    return best ? { p: best, kind: 'edge' } : { p: round10(p0), kind: 'free' };
  }
  // 1. Hörn
  let best: Point | null = null;
  let bd = tol;
  for (const p of t.pts) {
    const d = dist(raw, p);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  if (best) return { p: best, kind: 'corner' };
  // 2. Vinkelrätt från första punkten mot en kant (kortaste avståndet)
  if (anchor) {
    for (const s of t.segs) {
      const pr = projectOnSegment(anchor, s.a, s.b);
      if (pr.t <= 0 || pr.t >= 1 || pr.dist < 1) continue;
      const d = dist(raw, pr.point);
      if (d < bd) {
        bd = d;
        best = pr.point;
      }
    }
    if (best) return { p: best, kind: 'perp' };
  }
  // 3. På en kant
  bd = tol;
  for (const s of t.segs) {
    const pr = projectOnSegment(raw, s.a, s.b);
    if (pr.dist < bd) {
      bd = pr.dist;
      best = pr.point;
    }
  }
  if (best) return { p: best, kind: 'edge' };
  return { p: round10(raw), kind: 'free' };
}

const round10 = (p: Point) => ({ x: Math.round(p.x / 10) * 10, y: Math.round(p.y / 10) * 10 });

/** Var en kant korsar den vågräta (horiz) eller lodräta linjen genom o */
function crossAxis(s: Seg, o: Point, horiz: boolean): Point | null {
  if (horiz) {
    const dy = s.b.y - s.a.y;
    if (Math.abs(dy) < 1e-9) return null;
    const k = (o.y - s.a.y) / dy;
    if (k < 0 || k > 1) return null;
    return { x: s.a.x + k * (s.b.x - s.a.x), y: o.y };
  }
  const dx = s.b.x - s.a.x;
  if (Math.abs(dx) < 1e-9) return null;
  const k = (o.x - s.a.x) / dx;
  if (k < 0 || k > 1) return null;
  return { x: o.x, y: s.a.y + k * (s.b.y - s.a.y) };
}

const r1 = (p: Point) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });

export function addMeasure(floor: Floor, a: Point, b: Point): { floor: Floor; id: string } {
  const m: Measure = { id: newId('mt'), a: r1(a), b: r1(b) };
  return { floor: { ...floor, measures: [...(floor.measures ?? []), m] }, id: m.id };
}

export function updateMeasure(floor: Floor, id: string, patch: Partial<Omit<Measure, 'id'>>): Floor {
  const p = { ...patch };
  if (p.a) p.a = r1(p.a);
  if (p.b) p.b = r1(p.b);
  return { ...floor, measures: (floor.measures ?? []).map((m) => (m.id === id ? { ...m, ...p } : m)) };
}

export function deleteMeasure(floor: Floor, id: string): Floor {
  const rest = (floor.measures ?? []).filter((m) => m.id !== id);
  return { ...floor, measures: rest.length ? rest : undefined };
}

export function clearMeasures(floor: Floor): Floor {
  return floor.measures ? { ...floor, measures: undefined } : floor;
}

/** Måttet närmast punkten (inom tol mm), för att markera det */
export function hitMeasure(floor: Floor, p: Point, tol: number): Measure | undefined {
  let best: Measure | undefined;
  let bd = tol;
  for (const m of floor.measures ?? []) {
    const d = projectOnSegment(p, m.a, m.b).dist;
    if (d < bd) {
      bd = d;
      best = m;
    }
  }
  return best;
}

/** Längden i hela millimeter */
export const measureLength = (m: { a: Point; b: Point }) => Math.round(dist(m.a, m.b));

/** "2 355 mm" eller "2,36 m" beroende på hur långt det är */
export function measureLabel(mm: number): string {
  if (mm < 10000) return `${Math.round(mm).toLocaleString('sv-SE')} mm`;
  return `${(mm / 1000).toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`;
}

/** Riktning längs måttet (för text och ändstreck) */
export const measureDir = (m: { a: Point; b: Point }) => normalize(sub(m.b, m.a));
