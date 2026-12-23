// Situationsplan: tomtgränsen, huset sett uppifrån (takets kontur och fasadliv), uppfarter, träd och
// husets avstånd till varje tomtgräns. Underlaget är en egen skiss – till bygglovet ritas den på
// kommunens nybyggnadskarta.
import { formatM } from '../editor/format';
import { prickPolys } from '../model/detaljplan';
import { EDGE_COLOR, ISLAND_COLOR, pavingMat, pavingShape, pavingSorted } from '../model/paving';
import { houseFootprint, plotCheck } from '../model/plot';
import { roofModel } from '../model/roof';
import type { House, Point } from '../model/types';
import { furniturePrims } from './plan';
import { bboxOf, LW, type Drawing, type Prim } from './primitives';
import { levelLabel } from './ground';
import { solarGroups } from '../model/solar';
import { builtBalconies } from '../model/balcony';
import { builtRoofWindows } from '../model/roofwindow';
import { terrain } from '../model/terrain';

export function buildSitePlan(house: House, scale: number): Drawing | null {
  const info = plotCheck(house);
  if (!info) return null;
  const prims: Prim[] = [];
  const ground = house.floors.find((f) => f.level === 0);

  // Uppfarter och trädgårdsytor
  for (const pv of pavingSorted(ground?.paving)) {
    const s = pavingShape(pv);
    prims.push({ t: 'poly', pts: s.outer, closed: true, fill: pavingMat(pv.mat).color, stroke: pavingMat(pv.mat).color, width: LW.hair, layer: 'MARK' });
    for (const h of s.holes) prims.push({ t: 'poly', pts: h, closed: true, fill: ISLAND_COLOR, stroke: '#000', width: LW.hair, layer: 'MARK' });
    if (pv.edge !== false) for (const l of s.edges) prims.push({ t: 'poly', pts: l, closed: false, stroke: EDGE_COLOR, width: LW.thin, layer: 'MARK' });
  }
  // Prickmark: mark som inte får bebyggas, prickad
  for (const pr of prickPolys(house)) {
    prims.push({ t: 'poly', pts: pr.poly, closed: true, stroke: '#000', width: LW.hair, layer: 'MARK' });
    const xs = pr.poly.map((p) => p.x), ys = pr.poly.map((p) => p.y);
    const step = 3 * scale;
    for (let y = Math.ceil(Math.min(...ys) / step) * step; y < Math.max(...ys); y += step)
      for (let x = Math.ceil(Math.min(...xs) / step) * step + ((y / step) % 2 ? step / 2 : 0); x < Math.max(...xs); x += step)
        if (inside({ x, y }, pr.poly)) prims.push({ t: 'poly', pts: circle({ x, y }, 0.35 * scale), closed: true, fill: '#000', layer: 'MARK' });
  }
  // Träd, buskar och bilar
  if (ground) prims.push(...furniturePrims(ground, true));

  // Huset: takets delar sedda uppifrån, och fasadlivet streckat
  const fp = houseFootprint(house);
  for (const x of builtBalconies(house)) prims.push({ t: 'poly', pts: x.poly, closed: true, fill: '#f2f2f2', stroke: '#000', width: LW.thin, layer: 'VAGG_YTTER' });
  const roof = (roofModel(house)?.polys ?? []).filter((p) => p.kind === 'roof');
  if (roof.length) {
    for (const p of roof)
      prims.push({ t: 'poly', pts: p.pts.map((q) => ({ x: q.x, y: q.y })), closed: true, fill: '#d4d4d4', stroke: '#000', width: LW.thin, layer: 'TAK', join: 'round' });
    for (const g of solarGroups(house)) for (const p of g.on) prims.push({ t: 'poly', pts: p.corners.map((q) => ({ x: q.x, y: q.y })), closed: true, fill: '#7c8698', stroke: '#000', width: LW.hair, layer: 'TAK' });
    for (const w of builtRoofWindows(house)) prims.push({ t: 'poly', pts: w.hole, closed: true, fill: '#fff', stroke: '#000', width: LW.hair, layer: 'TAK' });
    for (const o of fp.outer) prims.push({ t: 'poly', pts: o, closed: true, stroke: '#000', width: LW.thin, dash: true, layer: 'VAGG_YTTER' });
  } else for (const o of fp.outer) prims.push({ t: 'poly', pts: o, closed: true, fill: '#c8c8c8', stroke: '#000', width: LW.wall, layer: 'VAGG_YTTER' });
  for (const h of fp.holes) prims.push({ t: 'poly', pts: h, closed: true, fill: '#fff', stroke: '#000', width: LW.thin, layer: 'VAGG_YTTER' });

  // Tomtgränsen: tjock streckad linje med hörnpunkter
  prims.push({ t: 'poly', pts: info.pts, closed: true, stroke: '#000', width: LW.wall, dash: true, layer: 'MARK' });
  for (const p of info.pts) prims.push({ t: 'poly', pts: circle(p, 1.2 * scale), closed: true, fill: '#000', layer: 'MARK' });

  // Sidornas längd utanför tomten
  const ccw = signedArea(info.pts) > 0;
  for (const s of info.sides) {
    const d = { x: s.b.x - s.a.x, y: s.b.y - s.a.y };
    const l = Math.hypot(d.x, d.y) || 1;
    const n = ccw ? { x: d.y / l, y: -d.x / l } : { x: -d.y / l, y: d.x / l };
    const m = { x: (s.a.x + s.b.x) / 2 + n.x * 3 * scale, y: (s.a.y + s.b.y) / 2 + n.y * 3 * scale };
    let ang = (Math.atan2(d.y, d.x) * 180) / Math.PI;
    if (ang > 90) ang -= 180;
    if (ang < -90) ang += 180;
    prims.push({ t: 'text', p: { x: m.x, y: m.y + 0.9 * scale }, text: formatM(s.length), size: 2.2, anchor: 'middle', rotate: ang, layer: 'MATT' });
  }

  // Husets avstånd till varje tomtgräns
  if (!info.empty)
    for (const s of info.sides) {
      if (s.d < 300 || s.d > 60000) continue;
      const col = s.tooClose ? '#b03a2e' : '#000';
      prims.push({ t: 'line', a: s.from, b: s.to, width: LW.thin, color: col, layer: 'MATT' });
      for (const e of [s.from, s.to]) prims.push({ t: 'poly', pts: circle(e, 0.6 * scale), closed: true, fill: col, layer: 'MATT' });
      const m = { x: (s.from.x + s.to.x) / 2, y: (s.from.y + s.to.y) / 2 };
      const d = { x: s.to.x - s.from.x, y: s.to.y - s.from.y };
      let ang = (Math.atan2(d.y, d.x) * 180) / Math.PI;
      if (ang > 90) ang -= 180;
      if (ang < -90) ang += 180;
      const l = Math.hypot(d.x, d.y) || 1;
      // Texten en bit vid sidan av linjen
      const off = { x: (-d.y / l) * 1.6 * scale, y: (d.x / l) * 1.6 * scale };
      prims.push({ t: 'text', p: { x: m.x + off.x, y: m.y + off.y }, text: (s.d / 1000).toFixed(1).replace('.', ','), size: 2.6, bold: true, anchor: 'middle', rotate: ang, color: col, layer: 'MATT' });
    }

  // Höjder: den befintliga markens höjdkurvor över tomten, höjden i tomtens hörn och golvets höjd
  const T = terrain(house);
  if (T) {
    const v = { x: -T.u.y, y: T.u.x };
    const ts = info.pts.map((p) => p.x * T.u.x + p.y * T.u.y);
    const zs = ts.map((t) => T.naturalAt(t));
    const [zMin, zMax] = [Math.min(...zs), Math.max(...zs)];
    const step = zMax - zMin > 8000 ? 1000 : 500;
    for (let z = Math.ceil(zMin / step) * step; z <= zMax; z += step) {
      // Var längs lutningen den befintliga marken har höjden z (marken sjunker längs u)
      let lo = Math.min(...ts) - 1000, hi = Math.max(...ts) + 1000;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (T.naturalAt(mid) > z) lo = mid;
        else hi = mid;
      }
      const t = (lo + hi) / 2;
      const o = { x: T.u.x * t, y: T.u.y * t };
      for (const [a, b] of lineInPolygon(o, v, info.pts)) {
        // Kurvorna under huset och uppfarterna, texterna ovanpå
        prims.unshift({ t: 'line', a, b, width: LW.hair, color: '#7a6a4f', dash: true, layer: 'MARK' });
        const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const p = { x: a.x + ((b.x - a.x) / L) * 7 * scale, y: a.y + ((b.y - a.y) / L) * 7 * scale };
        let ang = (Math.atan2(v.y, v.x) * 180) / Math.PI;
        if (ang > 90) ang -= 180;
        if (ang < -90) ang += 180;
        prims.push({ t: 'text', p: { x: p.x - T.u.x * 0.7 * scale, y: p.y - T.u.y * 0.7 * scale }, text: levelLabel(house, z), size: 1.8, anchor: 'middle', rotate: ang, color: '#7a6a4f', layer: 'MARK' });
      }
    }
    // Befintlig mark i tomtens hörn
    info.pts.forEach((p, i) => {
      const c = { x: p.x, y: p.y };
      const out = { x: c.x - (info.pts.reduce((s, q) => s + q.x, 0) / info.pts.length), y: c.y - (info.pts.reduce((s, q) => s + q.y, 0) / info.pts.length) };
      const l = Math.hypot(out.x, out.y) || 1;
      prims.push({ t: 'text', p: { x: c.x + (out.x / l) * 3 * scale, y: c.y + (out.y / l) * 3 * scale + 0.7 * scale }, text: levelLabel(house, zs[i]), size: 2, anchor: 'middle', color: '#7a6a4f', layer: 'MARK' });
    });
    // Golvets höjd mitt i huset
    const all = fp.outer.flat();
    if (all.length) {
      const c = { x: all.reduce((s, p) => s + p.x, 0) / all.length, y: all.reduce((s, p) => s + p.y, 0) / all.length };
      prims.push({ t: 'text', p: { x: c.x, y: c.y + 1 * scale }, text: `Golv ${levelLabel(house, 0)}`, size: 2.6, bold: true, anchor: 'middle', layer: 'TEXT' });
    }
  }

  if (house.plot?.name) {
    const c = labelSpot(info.pts, fp.outer);
    prims.push({ t: 'text', p: c, text: house.plot.name, size: 3.2, bold: true, anchor: 'middle', layer: 'TEXT' });
  }
  return { prims, bbox: bboxOf(prims, scale) };
}

/** Delarna av den oändliga linjen o + v·s som ligger inne i polygonen */
function lineInPolygon(o: Point, v: Point, poly: Point[]): [Point, Point][] {
  const ss: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const e = { x: b.x - a.x, y: b.y - a.y };
    const den = v.x * e.y - v.y * e.x;
    if (Math.abs(den) < 1e-9) continue;
    const w = { x: a.x - o.x, y: a.y - o.y };
    const s = (w.x * e.y - w.y * e.x) / den;
    const r = (w.x * v.y - w.y * v.x) / den;
    if (r >= 0 && r < 1) ss.push(s);
  }
  ss.sort((p, q) => p - q);
  const out: [Point, Point][] = [];
  for (let i = 0; i + 1 < ss.length; i += 2) out.push([{ x: o.x + v.x * ss[i], y: o.y + v.y * ss[i] }, { x: o.x + v.x * ss[i + 1], y: o.y + v.y * ss[i + 1] }]);
  return out;
}

function circle(c: Point, r: number): Point[] {
  return Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
  });
}

function signedArea(pts: Point[]) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a.x * b.y - a.y * b.x;
  }
  return s;
}

/** En plats för fastighetsbeteckningen: inne på tomten, så långt från huset som möjligt */
function labelSpot(plot: Point[], houses: Point[][]): Point {
  const house = houses.flatMap((o) => edgePoints(o));
  const xs = plot.map((p) => p.x), ys = plot.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let best = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, bestD = -1;
  for (let i = 1; i < 12; i++)
    for (let j = 1; j < 12; j++) {
      const p = { x: x0 + ((x1 - x0) * i) / 12, y: y0 + ((y1 - y0) * j) / 12 };
      if (!inside(p, plot) || houses.some((o) => inside(p, o))) continue;
      const dEdge = Math.min(...plot.map((a, k) => segDist(p, a, plot[(k + 1) % plot.length])));
      const dHouse = house.length ? Math.min(...house.map((q) => Math.hypot(q.x - p.x, q.y - p.y))) : 1e9;
      const d = Math.min(dEdge * 1.5, dHouse);
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
  return best;
}

/** Punkter längs en polygons kanter, var 50:e cm */
function edgePoints(poly: Point[]): Point[] {
  const out: Point[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 500));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  });
  return out;
}

function inside(p: Point, poly: Point[]) {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) r = !r;
  }
  return r;
}

function segDist(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
