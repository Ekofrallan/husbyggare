import type { Point } from './types';

export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const mul = (a: Point, s: number): Point => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
export const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
export const len = (a: Point) => Math.hypot(a.x, a.y);
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const normalize = (a: Point): Point => {
  const l = len(a);
  return l === 0 ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
};
/** Vänsternormal till en riktning */
export const leftNormal = (d: Point): Point => ({ x: -d.y, y: d.x });
export const roundPoint = (p: Point): Point => ({ x: Math.round(p.x), y: Math.round(p.y) });
export const samePoint = (a: Point, b: Point, tol = 1) => dist(a, b) <= tol;
export const pointKey = (p: Point) => `${Math.round(p.x)},${Math.round(p.y)}`;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function projectOnSegment(p: Point, a: Point, b: Point) {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 === 0 ? 0 : dot(sub(p, a), ab) / l2;
  const tc = clamp(t, 0, 1);
  const point = add(a, mul(ab, tc));
  return { t, tc, point, dist: dist(p, point) };
}

/** Skärning mellan linjerna p1→p2 och p3→p4. t och u är parametrar längs respektive linje. */
export function segmentIntersection(p1: Point, p2: Point, p3: Point, p4: Point) {
  const r = sub(p2, p1);
  const s = sub(p4, p3);
  const d = cross(r, s);
  if (Math.abs(d) < 1e-9) return null;
  const qp = sub(p3, p1);
  const t = cross(qp, s) / d;
  const u = cross(qp, r) / d;
  return { point: add(p1, mul(r, t)), t, u };
}

/** Skärning mellan två linjer givna som punkt + riktning */
export function lineIntersection(p: Point, d1: Point, q: Point, d2: Point): Point | null {
  const x = segmentIntersection(p, add(p, d1), q, add(q, d2));
  return x ? x.point : null;
}

/** Signerad area (positiv = moturs i ett system med y uppåt) */
export function polygonArea(poly: Point[]) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) s += cross(poly[i], poly[(i + 1) % poly.length]);
  return s / 2;
}

export function polygonPerimeter(poly: Point[]) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) s += dist(poly[i], poly[(i + 1) % poly.length]);
  return s;
}

export function pointInPolygon(p: Point, poly: Point[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function polygonCentroid(poly: Point[]): Point {
  const A = polygonArea(poly);
  if (Math.abs(A) < 1e-9) {
    const s = poly.reduce((acc, p) => add(acc, p), { x: 0, y: 0 });
    return mul(s, 1 / Math.max(1, poly.length));
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const c = cross(a, b);
    cx += (a.x + b.x) * c;
    cy += (a.y + b.y) * c;
  }
  return { x: cx / (6 * A), y: cy / (6 * A) };
}

/** En punkt garanterat inne i polygonen, lämplig för etikett */
export function labelPoint(poly: Point[]): Point {
  const c = polygonCentroid(poly);
  if (pointInPolygon(c, poly)) return c;
  const xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (a.y > c.y !== b.y > c.y) xs.push(a.x + ((c.y - a.y) * (b.x - a.x)) / (b.y - a.y));
  }
  xs.sort((p, q) => p - q);
  let best: Point | null = null;
  let bestW = -1;
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const w = xs[i + 1] - xs[i];
    if (w > bestW) {
      bestW = w;
      best = { x: (xs[i] + xs[i + 1]) / 2, y: c.y };
    }
  }
  return best ?? poly[0];
}

/** Är polygonen konvex? */
export function isConvex(poly: Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const c = cross(sub(poly[(i + 1) % poly.length], poly[i]), sub(poly[(i + 2) % poly.length], poly[(i + 1) % poly.length]));
    if (Math.abs(c) < 1e-6) continue;
    if (sign && Math.sign(c) !== sign) return false;
    sign = Math.sign(c);
  }
  return true;
}

/**
 * Den del av polygonen `subject` (får vara konkav) som ligger inuti den konvexa polygonen `clip`.
 * Tom lista om de inte överlappar.
 */
export function clipToConvex(subject: Point[], clip: Point[]): Point[] {
  const ccw = polygonArea(clip) > 0 ? 1 : -1;
  let out = subject.slice();
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const side = (p: Point) => ccw * cross(sub(b, a), sub(p, a));
    const inp = out;
    out = [];
    inp.forEach((p, j) => {
      const q = inp[(j + 1) % inp.length];
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq);
        out.push({ x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) });
      }
    });
  }
  return out.length >= 3 && Math.abs(polygonArea(out)) > 1 ? out : [];
}

/** Den del av polygonen som ligger på vänster sida (sign = 1) eller höger sida (sign = -1) om linjen a→b */
export function halfPlane(poly: Point[], a: Point, b: Point, sign: number): Point[] {
  const side = (p: Point) => sign * cross(sub(b, a), sub(p, a));
  const out: Point[] = [];
  poly.forEach((p, j) => {
    const q = poly[(j + 1) % poly.length];
    const sp = side(p);
    const sq = side(q);
    if (sp >= 0) out.push(p);
    if ((sp >= 0) !== (sq >= 0)) {
      const t = sp / (sp - sq);
      out.push({ x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) });
    }
  });
  return out.length >= 3 && Math.abs(polygonArea(out)) > 1 ? out : [];
}

/**
 * Den konvexa polygonen A minus den konvexa polygonen B, som en lista med konvexa bitar (utan hål).
 * Bitarna delar kanter exakt, så de kan ritas bredvid varandra som en yta.
 */
export function convexMinus(A: Point[], B: Point[]): Point[][] {
  const sign = polygonArea(B) > 0 ? 1 : -1;
  const out: Point[][] = [];
  let rest = A;
  for (let i = 0; i < B.length && rest.length; i++) {
    const a = B[i];
    const b = B[(i + 1) % B.length];
    const outside = halfPlane(rest, a, b, -sign);
    if (outside.length) out.push(outside);
    rest = halfPlane(rest, a, b, sign);
  }
  // Inget överlapp alls: A är oförändrad
  return rest.length ? out : [A];
}

/** Ta bort punkter som ligger på en rak linje mellan grannarna */
export function removeCollinear(poly: Point[]): Point[] {
  const out = poly.slice();
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const p = out[(i - 1 + out.length) % out.length];
      const c = out[i];
      const n = out[(i + 1) % out.length];
      if (samePoint(p, c) || Math.abs(cross(sub(c, p), sub(n, c))) < 0.002 * dist(p, c) * dist(c, n)) {
        out.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return out;
}
