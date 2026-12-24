// Takets kanter och detaljer: takfot (takfotsbräda + hängränna), gavelkant (vindskiva), övre fri kant på
// pulpettak, nock och grater (nockpannor) och stuprör ner längs fasaden. Räknas fram ur takytorna i
// takmodellen, så att det fungerar för alla taktyper, vinklar, släptak och takkupor.
// Plåt (flash): i ränndalar där två takfall möts inåt, där takkupans tak möter huvudtaket och längs
// kupans sidor där de står på taket.
import { clipToConvex, pointInPolygon } from './geometry';
import { floorElevations } from './levels';
import { crossingRoofs, type RoofModel, type RoofPoly } from './roof';
import type { House, Point } from './types';
import { isOuterKind } from './types';

export interface P3 {
  x: number;
  y: number;
  z: number;
}

/** En kant på taket. out = vågrät riktning ut från taket (enhetsvektor i planet) */
export interface TrimEdge {
  a: P3;
  b: P3;
  out: Point;
}

/** Stuprör: från rännan (top) snett in till fasaden och rakt ner till marken eller ett lägre tak */
export interface Downpipe {
  /** Under rännan */
  top: P3;
  /** Vid fasaden, strax under rännan */
  wall: P3;
  /** Nedre änden */
  bottom: P3;
  /** Ut från fasaden (för utkastaren längst ner); null om röret slutar på ett tak */
  kick: Point | null;
}

export interface RoofTrim {
  eaves: TrimEdge[];
  verges: TrimEdge[];
  tops: TrimEdge[];
  /** slope = brantaste takfallets lutning (tan) vid kanten */
  ridges: { a: P3; b: P3; slope: number }[];
  pipes: Downpipe[];
  /** Plåtremsor som konvexa polygoner, redan lyfta en bit över takytan */
  flash: P3[][];
}

interface Plane {
  nx: number;
  ny: number;
  nz: number;
  d: number;
}

function planeOf(pts: P3[]): Plane | null {
  // Newells metod – tål polygoner med fler än tre hörn
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    nx += (p.y - q.y) * (p.z + q.z);
    ny += (p.z - q.z) * (p.x + q.x);
    nz += (p.x - q.x) * (p.y + q.y);
  }
  const l = Math.hypot(nx, ny, nz);
  if (l < 1e-9 || Math.abs(nz / l) < 1e-4) return null;
  if (nz < 0) (nx = -nx), (ny = -ny), (nz = -nz);
  nx /= l, ny /= l, nz /= l;
  const p = pts[0];
  return { nx, ny, nz, d: -(nx * p.x + ny * p.y + nz * p.z) };
}

/** Polygonens yta i planet (mm², med tecken) */
function planArea(pts: Point[]) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    s += p.x * q.y - q.x * p.y;
  }
  return s / 2;
}

const zOn = (pl: Plane, p: Point) => -(pl.nx * p.x + pl.ny * p.y + pl.d) / pl.nz;

/** Avstånd från punkten till linjen genom a–b (3D) och läget längs linjen (0..1) */
function lineDist(p: P3, a: P3, b: P3) {
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
  const L2 = ux * ux + uy * uy + uz * uz;
  const t = ((p.x - a.x) * ux + (p.y - a.y) * uy + (p.z - a.z) * uz) / L2;
  const cx = a.x + ux * t, cy = a.y + uy * t, cz = a.z + uz * t;
  return { d: Math.hypot(p.x - cx, p.y - cy, p.z - cz), t };
}

const RIDGE_TOL = 30;

export function roofTrim(house: House, model: RoofModel | null): RoofTrim {
  const res: RoofTrim = { eaves: [], verges: [], tops: [], ridges: [], pipes: [], flash: [] };
  if (!model) return res;
  const roofs: { poly: RoofPoly; plan: Point[]; pl: Plane; minZ: number; area: number }[] = [];
  for (const poly of model.polys) {
    if (poly.kind !== 'roof' || poly.pts.length < 3) continue;
    const pl = planeOf(poly.pts);
    if (!pl) continue;
    roofs.push({ poly, plan: poly.pts.map((p) => ({ x: p.x, y: p.y })), pl, minZ: Math.min(...poly.pts.map((p) => p.z)), area: Math.abs(planArea(poly.pts)) });
  }
  /** Plåtremsa på takytan pl längs a–b, w mm bred åt riktningen dir (i planet) */
  const strip = (a: Point, b: Point, dir: Point, w: number, pl: Plane, within?: Point[]) => {
    const L = 14;
    const at = (p: Point): P3 => ({ x: p.x, y: p.y, z: zOn(pl, p) + L });
    const off = (p: Point) => ({ x: p.x + dir.x * w, y: p.y + dir.y * w });
    const quad = [a, b, off(b), off(a)];
    // Klipps mot takytan så att remsan inte sticker ut förbi nocken
    const pts = within ? clipToConvex(quad, within) : quad;
    if (pts.length >= 3) res.flash.push(pts.map(at));
  };

  roofs.forEach((R, ri) => {
    const pts = R.poly.pts;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 60) continue;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      let out = { x: -(b.y - a.y) / L, y: (b.x - a.x) / L };
      if (pointInPolygon({ x: mid.x + out.x * 20, y: mid.y + out.y * 20 }, R.plan)) out = { x: -out.x, y: -out.y };
      const midZ = (a.z + b.z) / 2;

      // Delar kanten med en annan takyta?
      let shared = false;
      for (let rj = 0; rj < roofs.length; rj++) {
        if (rj === ri) continue;
        const Q = roofs[rj];
        const qp = Q.poly.pts;
        for (let j = 0; j < qp.length; j++) {
          const c = qp[j], d = qp[(j + 1) % qp.length];
          const lc = lineDist(c, a, b), ld = lineDist(d, a, b);
          if (lc.d > RIDGE_TOL || ld.d > RIDGE_TOL) continue;
          const lo = Math.max(0, Math.min(lc.t, ld.t)), hi = Math.min(1, Math.max(lc.t, ld.t));
          if ((hi - lo) * L < 50) continue;
          // Ligger båda ytorna på samma sida om kanten går den ena in under den andra (t.ex. under kupans
          // takutsprång) – det är ingen skarv
          const m = (lo + hi) / 2;
          if (pointInPolygon({ x: a.x + (b.x - a.x) * m - out.x * 20, y: a.y + (b.y - a.y) * m - out.y * 20 }, Q.plan)) continue;
          shared = true;
          const coplanar = Math.abs(R.pl.nx * Q.pl.nx + R.pl.ny * Q.pl.ny + R.pl.nz * Q.pl.nz) > 0.9995;
          if (coplanar || rj < ri) break; // skarv i samma takfall, eller redan räknad från andra hållet
          // Nock/grat när den andra ytans plan ligger över den här ytan innanför kanten (konvext), annars ränndal
          const pin = { x: mid.x - out.x * 200, y: mid.y - out.y * 200 };
          if (zOn(Q.pl, pin) > zOn(R.pl, pin) + 1) {
            const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
            const g = (p: Plane) => Math.hypot(p.nx, p.ny) / p.nz;
            res.ridges.push({ a: at(lo), b: at(hi), slope: Math.max(g(R.pl), g(Q.pl)) });
          } else {
            // Ränndal: plåt på båda takfallen
            const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
            strip(at(lo), at(hi), { x: -out.x, y: -out.y }, 230, R.pl);
            strip(at(lo), at(hi), out, 230, Q.pl);
          }
          break;
        }
      }
      if (shared) continue;

      const into = Math.abs(a.z - b.z) >= 20 ? res.verges : midZ <= R.minZ + 20 ? res.eaves : res.tops;
      // Där kanten går in under en annan flygels tak ligger den inne i huset – där ska ingen bräda eller ränna sitta
      const over = roofs.filter((Q) => crossingRoofs(R.poly, Q.poly));
      const n = over.length ? Math.ceil(L / 25) : 1;
      const at = (t: number): P3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
      const hidden = (t: number) => {
        const e = at(t);
        const p = { x: e.x - out.x * 20, y: e.y - out.y * 20 };
        return over.some((Q) => pointInPolygon(p, Q.plan) && zOn(Q.pl, p) > zOn(R.pl, p) + 5);
      };
      const free: [number, number][] = [];
      let from: number | null = null;
      for (let k = 0; k <= n; k++) {
        const ok = k < n && !hidden((k + 0.5) / n);
        if (ok && from === null) from = k / n;
        if (!ok && from !== null) {
          free.push([from, k / n]);
          from = null;
        }
      }
      if (free.length !== 1 || free[0][0] > 0 || free[0][1] < 1) {
        for (const [t0, t1] of free) {
          if ((t1 - t0) * L < 60) continue;
          // Den fria biten får bräda och ränna om inget annat tak ligger an precis utanför
          const m = at((t0 + t1) / 2);
          const x = { x: m.x + out.x * 60, y: m.y + out.y * 60 };
          if (!roofs.some((Q, rj) => rj !== ri && pointInPolygon(x, Q.plan) && zOn(Q.pl, x) > m.z - 300)) into.push({ a: at(t0), b: at(t1), out });
        }
        continue;
      }

      // Ligger det ett annat tak i samma höjd (eller högre) precis utanför? Då är kanten en skarv mot det
      // taket (takkupa, tak mot en högre vägg, hål i taket) – ingen bräda eller ränna där.
      const o = { x: mid.x + out.x * 60, y: mid.y + out.y * 60 };
      const cover = roofs.find((Q, rj) => rj !== ri && pointInPolygon(o, Q.plan) && zOn(Q.pl, o) > midZ - 300);
      if (cover && R.poly.facet) {
        // Litet takfall i ett innerhörn: ränndal mot de stora takfallen (som kan vara delade i bitar)
        const n = Math.max(1, Math.round(L / 250));
        for (let k = 0; k < n; k++) {
          const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
          const p = at(k / n), q = at((k + 1) / n), m = at((k + 0.5) / n);
          const x = { x: m.x + out.x * 60, y: m.y + out.y * 60 };
          const C = roofs.find((r) => !r.poly.facet && pointInPolygon(x, r.plan) && Math.abs(zOn(r.pl, x) - zOn(R.pl, x)) < 150);
          if (!C) continue;
          strip(p, q, { x: -out.x, y: -out.y }, 200, R.pl, R.plan);
          strip(p, q, out, 200, C.pl);
        }
        continue;
      }
      if (cover) {
        // Ett mindre tak (takkupans) som slutar mot ett större i samma höjd: ränndal med plåt
        // (taken möts längs hela kanten – inte en takfot som bara delvis ligger över det andra taket)
        const meets = (p: P3) => {
          const q = { x: p.x + out.x * 60, y: p.y + out.y * 60 };
          return pointInPolygon(q, cover.plan) && Math.abs(zOn(cover.pl, q) - zOn(R.pl, q)) < 150;
        };
        if (R.area < cover.area && meets(a) && meets(b)) {
          strip(a, b, { x: -out.x, y: -out.y }, 200, R.pl);
          strip(a, b, out, 200, cover.pl);
        }
        continue;
      }

      into.push({ a, b, out });
    }
  });

  // Flyglar vars tak går in i varandra: ytorna är inte delade längs ränndalen, så den räknas fram som
  // linjen där de två planen korsar varandra
  for (let i = 0; i < roofs.length; i++)
    for (let j = i + 1; j < roofs.length; j++) {
      const A = roofs[i], B = roofs[j];
      // Höjdskillnaden A − B är linjär i planet: gx·x + gy·y + g0 = 0 är skärningslinjen
      const gx = B.pl.nx / B.pl.nz - A.pl.nx / A.pl.nz, gy = B.pl.ny / B.pl.nz - A.pl.ny / A.pl.nz;
      const g = Math.hypot(gx, gy);
      if (g < 0.05) continue;
      const n = { x: gx / g, y: gy / g }; // åt det håll där A ligger överst
      const u = { x: -n.y, y: n.x };
      const p0 = A.plan[0];
      const dist = (zOn(A.pl, p0) - zOn(B.pl, p0)) / g;
      const o = { x: p0.x - n.x * dist, y: p0.y - n.y * dist };
      const at = (t: number) => ({ x: o.x + u.x * t, y: o.y + u.y * t });
      const ts = A.plan.map((p) => (p.x - o.x) * u.x + (p.y - o.y) * u.y);
      const t0 = Math.min(...ts), t1 = Math.max(...ts);
      const visible = (t: number) => {
        const p = at(t);
        for (const k of [-30, 30]) {
          const q = { x: p.x + n.x * k, y: p.y + n.y * k };
          if (!pointInPolygon(q, A.plan) || !pointInPolygon(q, B.plan)) return false;
        }
        const z = zOn(A.pl, p);
        return !roofs.some((R) => R !== A && R !== B && pointInPolygon(p, R.plan) && zOn(R.pl, p) > z + 50);
      };
      let start: number | null = null;
      for (let t = t0; t <= t1 + 50; t += 50) {
        const v = t <= t1 && visible(t);
        if (v && start === null) start = t;
        if (!v && start !== null) {
          if (t - 50 - start > 300) {
            const a = at(start - 25), b = at(t - 25);
            strip(a, b, n, 230, A.pl, A.plan);
            strip(a, b, { x: -n.x, y: -n.y }, 230, B.pl, B.plan);
          }
          start = null;
        }
      }
    }

  // Takkupans sidor står på taket: plåt längs foten, på taket utanför väggen
  for (const poly of model.polys) {
    if (poly.kind !== 'wall' || !poly.inside) continue;
    const n = poly.inside;
    const cen = { x: 0, y: 0, z: 0 };
    for (const p of poly.pts) (cen.x += p.x / poly.pts.length), (cen.y += p.y / poly.pts.length), (cen.z += p.z / poly.pts.length);
    for (let i = 0; i < poly.pts.length; i++) {
      const a = poly.pts[i], b = poly.pts[(i + 1) % poly.pts.length];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 100) continue;
      const mid = { x: (a.x + b.x) / 2 - n.x * 60, y: (a.y + b.y) / 2 - n.y * 60 };
      const midZ = (a.z + b.z) / 2;
      // Bara väggens nederkant (väggen ska ligga ovanför kanten), inte överkanten mot kupans eget tak
      const e = { x: b.x - a.x, y: b.y - a.y };
      const tc = ((cen.x - a.x) * e.x + (cen.y - a.y) * e.y) / (e.x * e.x + e.y * e.y);
      if (cen.z < a.z + (b.z - a.z) * tc + 10) continue;
      const Q = roofs.find((r) => pointInPolygon(mid, r.plan) && Math.abs(zOn(r.pl, mid) - midZ) < 120);
      if (!Q) continue;
      strip(a, b, { x: -n.x, y: -n.y }, 150, Q.pl);
      // Uppvik mot väggen
      const s = { x: -n.x * 4, y: -n.y * 4 };
      res.flash.push([
        { x: a.x + s.x, y: a.y + s.y, z: zOn(Q.pl, a) },
        { x: b.x + s.x, y: b.y + s.y, z: zOn(Q.pl, b) },
        { x: b.x + s.x, y: b.y + s.y, z: zOn(Q.pl, b) + 110 },
        { x: a.x + s.x, y: a.y + s.y, z: zOn(Q.pl, a) + 110 },
      ]);
    }
  }

  // Ett takfall kan vara delat i bitar (hål för takkupor) – kanter i linje slås ihop till en
  res.eaves = mergeEdges(res.eaves);
  res.tops = mergeEdges(res.tops);
  res.verges = mergeEdges(res.verges);
  res.pipes = downpipes(house, model, roofs, res.eaves);
  return res;
}

/** Slå ihop kanter som ligger i linje, åt samma håll och möts eller överlappar */
function mergeEdges(list: TrimEdge[]): TrimEdge[] {
  const out: TrimEdge[] = [];
  const left = [...list];
  while (left.length) {
    let e = left.shift()!;
    let grown = true;
    while (grown) {
      grown = false;
      for (let i = 0; i < left.length; i++) {
        const f = left[i];
        if (f.out.x * e.out.x + f.out.y * e.out.y < 0.999) continue;
        const la = lineDist(f.a, e.a, e.b), lb = lineDist(f.b, e.a, e.b);
        if (la.d > 30 || lb.d > 30) continue;
        const L = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y, e.b.z - e.a.z);
        const lo = Math.min(la.t, lb.t), hi = Math.max(la.t, lb.t);
        if (hi < -50 / L || lo > 1 + 50 / L) continue;
        // Ny kant från lägsta till högsta läge längs linjen
        const pts = [
          { t: 0, p: e.a },
          { t: 1, p: e.b },
          { t: la.t, p: f.a },
          { t: lb.t, p: f.b },
        ].sort((x, y) => x.t - y.t);
        e = { a: pts[0].p, b: pts[3].p, out: e.out };
        left.splice(i, 1);
        grown = true;
        break;
      }
    }
    out.push(e);
  }
  return out;
}

/** Stuprör vid rännornas ändar: ett per ränna (två om den är lång), fäst på fasaden under */
function downpipes(house: House, model: RoofModel, roofs: { plan: Point[]; pl: Plane }[], eaves: TrimEdge[]): Downpipe[] {
  const elev = floorElevations(house);
  const walls = house.floors.flatMap((f) =>
    f.walls.filter((w) => isOuterKind(w.kind) && w.kind !== 'oppen').map((w) => ({ w, top: (elev.get(f.id) ?? 0) + w.height })),
  );
  const out: Downpipe[] = [];
  const used: Point[] = [];
  for (const e of eaves) {
    const L = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
    if (L < 1500) continue;
    const u = { x: (e.b.x - e.a.x) / L, y: (e.b.y - e.a.y) / L };
    const ends = L > 12000 ? [0, 1] : [0];
    const zg = e.a.z - 130;
    for (const t of ends) {
      // Från rännans ände och inåt tills röret hamnar mot en vägg (takets utsprång vid gaveln hoppas över)
      let g: Point = { x: 0, y: 0 };
      let best: { t: number; half: number } | null = null;
      for (let off = 300; off <= Math.min(2500, L / 2) && !best; off += 200) {
        const s = t === 0 ? off : L - off;
        g = { x: e.a.x + u.x * s + e.out.x * 95, y: e.a.y + u.y * s + e.out.y * 95 };
        best = wallBehind(g);
      }
      if (!best || used.some((p) => Math.hypot(p.x - g.x, p.y - g.y) < 1500)) continue;
      const k = best.t - best.half - 60;
      if (k < 20) continue;
      const wp = { x: g.x - e.out.x * k, y: g.y - e.out.y * k };
      const zw = zg - Math.max(250, k * 0.8);
      // Slutar på ett lägre tak om det finns ett under röret, annars vid marken
      let floorZ = 0;
      let onRoof = false;
      for (const Q of roofs) {
        if (!pointInPolygon(wp, Q.plan)) continue;
        const z = zOn(Q.pl, wp);
        if (z < zw - 300 && z > floorZ) (floorZ = z), (onRoof = true);
      }
      used.push(g);
      out.push({
        top: { ...g, z: zg },
        wall: { ...wp, z: zw },
        bottom: { ...wp, z: onRoof ? floorZ + 60 : 200 },
        kick: onRoof ? null : e.out,
      });
    }

    /** Närmaste yttervägg rakt in från punkten g, med överkanten under takfoten */
    function wallBehind(g: Point) {
      let best: { t: number; half: number } | null = null;
      for (const { w, top } of walls) {
        if (top > e.a.z + 200 || top < e.a.z - 4500) continue;
        const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y;
        const den = e.out.x * dy - e.out.y * dx;
        if (Math.abs(den) < 1e-6) continue;
        // g + (-out)·k = a + (b-a)·m
        const rx = w.a.x - g.x, ry = w.a.y - g.y;
        const k = (rx * -dy + ry * dx) / den;
        const m = (-e.out.x * ry + e.out.y * rx) / den;
        const wl = Math.hypot(dx, dy);
        if (k < 0 || k > 2500 || m * wl < 150 || (1 - m) * wl < 150) continue;
        if (!best || k < best.t) best = { t: k, half: w.thickness / 2 };
      }
      return best;
    }
  }
  return out;
}
