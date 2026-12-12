// Tak på hus med sneda väggar. Huset delas upp i rätvinkliga flyglar som vanligt, men varje snett hörn
// fylls först ut till en fyrkant. Takytorna skärs sedan av mot husets verkliga form (plus takutsprånget)
// och väggarna byggs upp till taket där det är högre än väggen. Står hela huset snett i ritningen räknas
// flyglarna i ett vridet system (Wing.rot).
import { clipToConvex, convexMinus, cross, isConvex, pointInPolygon, polygonArea, removeCollinear, sub } from './geometry';
import type { P3, RoofPoly } from './roof';
import type { Point } from './types';

export const rotate = (p: Point, ang: number): Point => {
  if (!ang) return p;
  const c = Math.cos(ang), s = Math.sin(ang);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};

/** Husets huvudriktning: den vridning (radianer, -45°..45°) som flest meter vägg följer. 0 om huset står rakt. */
export function mainAngle(polys: Point[][]): number {
  const edges = polys.flatMap((poly) =>
    poly.map((p, i) => {
      const q = poly[(i + 1) % poly.length];
      let a = Math.atan2(q.y - p.y, q.x - p.x) % (Math.PI / 2);
      if (a > Math.PI / 4) a -= Math.PI / 2;
      if (a <= -Math.PI / 4) a += Math.PI / 2;
      return { a, l: Math.hypot(q.x - p.x, q.y - p.y) };
    }),
  );
  const TOL = Math.PI / 180;
  const diff = (a: number, b: number) => {
    const d = Math.abs(a - b);
    return Math.min(d, Math.PI / 2 - d);
  };
  const weight = (a: number) => edges.reduce((s, e) => s + (diff(e.a, a) < TOL ? e.l : 0), 0);
  let best = 0, bw = weight(0) * 1.05;
  for (const e of edges) {
    const w = weight(e.a);
    if (w > bw + 1) (best = e.a), (bw = w);
  }
  return Math.abs(best) < 0.001 ? 0 : best;
}

/** Flytta alla kanter utåt med o (mm) */
export function offsetPolygon(polyIn: Point[], o: number): Point[] {
  const poly = removeCollinear(polyIn);
  const s = polygonArea(poly) > 0 ? 1 : -1;
  const n = poly.length;
  const lines = poly.map((p, i) => {
    const q = poly[(i + 1) % n];
    const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const d = { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
    const out = { x: d.y * s, y: -d.x * s };
    return { p: { x: p.x + out.x * o, y: p.y + out.y * o }, d, out };
  });
  return poly.map((p, i) => {
    const A = lines[(i + n - 1) % n], B = lines[i];
    const den = cross(A.d, B.d);
    if (Math.abs(den) < 0.02) return { x: p.x + B.out.x * o, y: p.y + B.out.y * o };
    const t = cross(sub(B.p, A.p), B.d) / den;
    return { x: A.p.x + A.d.x * t, y: A.p.y + A.d.y * t };
  });
}

/** Dela en polygon i konvexa delar (öronklippning, sedan slås trianglar ihop så länge delen är konvex) */
export function convexParts(polyIn: Point[]): Point[][] {
  let poly = removeCollinear(polyIn);
  if (polygonArea(poly) < 0) poly = poly.slice().reverse();
  if (isConvex(poly)) return [poly];
  const rest = poly.slice();
  const parts: Point[][] = [];
  while (rest.length > 3) {
    let found = -1;
    for (let i = 0; i < rest.length && found < 0; i++) {
      const a = rest[(i + rest.length - 1) % rest.length], b = rest[i], c = rest[(i + 1) % rest.length];
      if (cross(sub(b, a), sub(c, b)) <= 1e-6) continue;
      const inTri = (p: Point) => cross(sub(b, a), sub(p, a)) >= 0 && cross(sub(c, b), sub(p, b)) >= 0 && cross(sub(a, c), sub(p, c)) >= 0;
      if (!rest.some((p) => p !== a && p !== b && p !== c && inTri(p))) found = i;
    }
    if (found < 0) break;
    const m = rest.length;
    parts.push([rest[(found + m - 1) % m], rest[found], rest[(found + 1) % m]]);
    rest.splice(found, 1);
  }
  if (rest.length >= 3) parts.push(rest);
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < parts.length && !merged; i++)
      for (let j = i + 1; j < parts.length && !merged; j++) {
        const A = parts[i], B = parts[j];
        for (let k = 0; k < A.length && !merged; k++) {
          const p = A[k], q = A[(k + 1) % A.length];
          const m = B.findIndex((x, t) => x === q && B[(t + 1) % B.length] === p);
          if (m < 0) continue;
          // A från q runt till p, sedan B:s övriga hörn
          const a = Array.from({ length: A.length }, (_, t) => A[(k + 1 + t) % A.length]);
          const b = Array.from({ length: B.length - 2 }, (_, t) => B[(m + 2 + t) % B.length]);
          const u = [...a, ...b];
          if (!u.every((x, t) => cross(sub(u[(t + 1) % u.length], x), sub(u[(t + 2) % u.length], u[(t + 1) % u.length])) >= -1)) continue;
          parts[i] = u;
          parts.splice(j, 1);
          merged = true;
        }
      }
  }
  return parts;
}

/** En sned vägg tvärs över ett innerhörn (båda ändarna är inåtgående hörn). c = innerhörnet utan den sneda väggen */
export interface InnerCut {
  p: Point;
  q: Point;
  c: Point;
}

/** Hitta sneda väggar i innerhörn, i ett system där huset står rakt */
export function innerCuts(polyIn: Point[]): InnerCut[] {
  const poly = removeCollinear(polyIn);
  const n = poly.length;
  const s = polygonArea(poly) > 0 ? 1 : -1;
  const reflex = (i: number) => s * cross(sub(poly[i], poly[(i + n - 1) % n]), sub(poly[(i + 1) % n], poly[i])) < 0;
  return poly.flatMap((p, i) => {
    const q = poly[(i + 1) % n];
    if (Math.abs(p.x - q.x) < 40 || Math.abs(p.y - q.y) < 40 || Math.hypot(p.x - q.x, p.y - q.y) < 500) return [];
    if (!reflex(i) || !reflex((i + 1) % n)) return [];
    const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    const c = [{ x: p.x, y: q.y }, { x: q.x, y: p.y }].find((k) => pointInPolygon({ x: m.x + (k.x - m.x) * 0.95, y: m.y + (k.y - m.y) * 0.95 }, poly));
    return c ? [{ p, q, c }] : [];
  });
}

/**
 * Takfall över en sned vägg i ett innerhörn: ett flackare fall som stiger inåt från väggen och möter de två
 * takfallen på var sida om ränndalen, strax nedanför nocken.
 */
export function innerFacet(cut: InnerCut, roofs: { poly: RoofPoly; half: number }[], H: number, size: number): RoofPoly | null {
  const l = Math.hypot(cut.q.x - cut.p.x, cut.q.y - cut.p.y);
  const d = { x: (cut.q.x - cut.p.x) / l, y: (cut.q.y - cut.p.y) / l };
  let n = { x: -d.y, y: d.x };
  let d0 = (cut.c.x - cut.p.x) * n.x + (cut.c.y - cut.p.y) * n.y;
  if (d0 < 0) (n = { x: -n.x, y: -n.y }), (d0 = -d0);
  const planes = roofs.map((r) => ({ z: planeOfPoly(r.poly.pts), half: r.half }));
  let k = Infinity;
  for (const pl of planes) {
    const z0 = pl.z({ x: 0, y: 0 });
    const g = { x: (pl.z({ x: 1000, y: 0 }) - z0) / 1000, y: (pl.z({ x: 0, y: 1000 }) - z0) / 1000 };
    const t = Math.hypot(g.x, g.y);
    const along = g.x * n.x + g.y * n.y;
    if (t < 1e-3 || along <= 0) return null;
    const e = (0.9 * pl.half * t) / along;
    k = Math.min(k, (along * e) / (d0 + e));
  }
  if (!isFinite(k)) return null;
  const z = (p: Point) => H + ((p.x - cut.p.x) * n.x + (p.y - cut.p.y) * n.y) * k;
  const at = (a: number, b: number) => ({ x: cut.p.x + d.x * a + n.x * b, y: cut.p.y + d.y * a + n.y * b });
  let r = [at(-size, -size), at(l + size, -size), at(l + size, size), at(-size, size)];
  for (const pl of planes) {
    const out: Point[] = [];
    r.forEach((p, i) => {
      const q = r[(i + 1) % r.length];
      const a = z(p) - pl.z(p), b = z(q) - pl.z(q);
      if (a >= 0) out.push(p);
      if (a >= 0 !== b >= 0) {
        const t = a / (a - b);
        out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      }
    });
    r = out;
    if (r.length < 3) return null;
  }
  return { kind: 'roof', along: d, pts: ordered(r).map((p) => ({ ...p, z: z(p) })) };
}

/** Planet genom polygonen (Newell): z vid punkten p */
export function planeOfPoly(pts: P3[]): (p: Point) => number {
  let nx = 0, ny = 0, nz = 0;
  const o = pts[0];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    nx += (p.y - q.y) * (p.z + q.z - 2 * o.z);
    ny += (p.z - q.z) * (p.x + q.x - 2 * o.x);
    nz += (p.x - q.x) * (p.y + q.y - 2 * o.y);
  }
  return (p) => (Math.abs(nz) < 1e-6 ? o.z : o.z - (nx * (p.x - o.x) + ny * (p.y - o.y)) / nz);
}

/** Takets plan räknas ur de tre första hörnen på flera ställen: börja där hörnet är tydligast */
function ordered(polyIn: Point[]): Point[] {
  const poly = removeCollinear(polyIn);
  let k = 0, best = -1;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], r = poly[(i + 2) % poly.length];
    const c = Math.abs(cross(sub(q, p), sub(r, q)));
    if (c > best) (best = c), (k = i);
  });
  return poly.map((_, i) => poly[(i + k) % poly.length]);
}

/** Takytan (konvex) inom de konvexa delarna `within`, minus de konvexa delarna `minus` */
export function clipRoof(poly: RoofPoly, within: Point[][], minus: Point[][]): RoofPoly[] {
  const z = planeOfPoly(poly.pts);
  const flat = poly.pts.map((p) => ({ x: p.x, y: p.y }));
  let pieces = within.map((w) => clipToConvex(flat, w)).filter((p) => p.length >= 3);
  for (const m of minus) pieces = pieces.flatMap((p) => (clipToConvex(p, m).length >= 3 ? convexMinus(p, m) : [p]));
  return pieces
    .filter((p) => p.length >= 3 && Math.abs(polygonArea(p)) > 2000)
    .map((p) => ({ ...poly, pts: ordered(p).map((q) => ({ ...q, z: z(q) })) }));
}

/** Valmat tak på en konvex form: ett takfall med samma lutning från varje vägg, det lägsta gäller */
export function hipRoof(foot: Point[], H: number, o: number, tan: number): RoofPoly[] {
  let poly = removeCollinear(foot);
  if (polygonArea(poly) < 0) poly = poly.slice().reverse();
  const edges = poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const d = { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
    return { p, d, n: { x: -d.y, y: d.x } }; // n = inåt
  });
  const dist = (e: (typeof edges)[0], p: Point) => (p.x - e.p.x) * e.n.x + (p.y - e.p.y) * e.n.y;
  const region = offsetPolygon(poly, o);
  return edges.flatMap((e) => {
    let r = region;
    for (const f of edges) {
      if (f === e) continue;
      const g = (p: Point) => dist(f, p) - dist(e, p);
      const out: Point[] = [];
      r.forEach((p, i) => {
        const q = r[(i + 1) % r.length];
        const a = g(p), b = g(q);
        if (a >= 0) out.push(p);
        if (a >= 0 !== b >= 0) {
          const t = a / (a - b);
          out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
        }
      });
      r = out;
      if (r.length < 3) return [];
    }
    if (Math.abs(polygonArea(r)) < 2000) return [];
    return [{ kind: 'roof' as const, along: e.d, pts: ordered(r).map((p) => ({ ...p, z: H + dist(e, p) * tan })) }];
  });
}

/**
 * Väggbitar mellan väggens överkant och taket längs kanten p→q (gavelspetsar, trekanter över sneda väggar).
 * roofs = takytor (gäller den högsta), base = väggens överkant, skip = sträckor utan vägg.
 */
export function wallUpToRoof(p: Point, q: Point, inward: Point, roofs: RoofPoly[], base: number | 'lowest', skip: (m: Point) => boolean): RoofPoly[] {
  const L = Math.hypot(q.x - p.x, q.y - p.y);
  if (L < 50) return [];
  const d = { x: (q.x - p.x) / L, y: (q.y - p.y) / L };
  const at = (s: number) => ({ x: p.x + d.x * s, y: p.y + d.y * s });
  const nudged = (s: number) => {
    const x = at(s);
    return { x: x.x + inward.x * 3, y: x.y + inward.y * 3 };
  };
  const planes = roofs.map((r) => ({ flat: r.pts.map((v) => ({ x: v.x, y: v.y })), z: planeOfPoly(r.pts) }));
  // Brytpunkter: där kanten korsar takytornas kanter, plus jämna steg (för ränndalar)
  const ss = new Set<number>([1, L - 1]);
  for (let s = 200; s < L - 1; s += 200) ss.add(s);
  const o = nudged(0);
  for (const { flat } of planes)
    flat.forEach((a, i) => {
      const b = flat[(i + 1) % flat.length];
      const e = sub(b, a);
      const den = cross(d, e);
      if (Math.abs(den) < 1e-6) return;
      const s = cross(sub(a, o), e) / den, t = cross(sub(a, o), d) / den;
      if (t < -0.001 || t > 1.001) return;
      for (const x of [s - 0.5, s + 0.5]) if (x > 1 && x < L - 1) ss.add(x);
    });
  const prof = [...ss].sort((a, b) => a - b).map((s) => {
    const x = nudged(s);
    let z: number | null = null;
    for (const pl of planes) if (pointInPolygon(x, pl.flat)) z = Math.max(z ?? -Infinity, pl.z(x));
    return { s, z: skip(at(s)) ? null : z };
  });
  const out: RoofPoly[] = [];
  let run: { s: number; z: number }[] = [];
  const flush = () => {
    const r = run;
    run = [];
    if (r.length < 2) return;
    const b = base === 'lowest' ? Math.min(...r.map((x) => x.z)) : base;
    // Bitar ovanför väggen; där taket går under väggens överkant börjar biten i skärningen
    for (let i = 0; i + 1 < r.length; i++) {
      // Slå ihop punkter i rak linje till en bit
      let j = i + 1;
      const k = (r[j].z - r[i].z) / (r[j].s - r[i].s);
      while (j + 1 < r.length && Math.abs(r[i].z + k * (r[j + 1].s - r[i].s) - r[j + 1].z) < 2) j++;
      const A = r[i], B = r[j];
      i = j - 1;
      if (A.z < b + 5 && B.z < b + 5) continue;
      const x = (s: number, z: number): P3 => ({ ...at(s), z });
      const c = A.s + ((b - A.z) * (B.s - A.s)) / (B.z - A.z || 1);
      const pts =
        A.z <= b + 1 ? [x(A.z < b ? c : A.s, b), x(B.s, b), x(B.s, B.z)]
        : B.z <= b + 1 ? [x(A.s, b), x(B.z < b ? c : B.s, b), x(A.s, A.z)]
        : [x(A.s, b), x(B.s, b), x(B.s, B.z), x(A.s, A.z)];
      out.push({ kind: 'wall', along: d, pts });
    }
  };
  for (const v of prof) {
    if (v.z === null) flush();
    else run.push({ s: v.s, z: v.z });
  }
  flush();
  return out;
}
