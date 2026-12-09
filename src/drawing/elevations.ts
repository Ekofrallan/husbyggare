// Fasadritningar: huset sett rakt från var och en av planens fyra sidor. Namnet (mot söder osv.)
// följer var norr är (house.north).
// Koordinater: x = längs fasaden (mm), y = -höjd (mm), så att marken ligger på y = 0.
import { add, dot, mul } from '../model/geometry';
import { wallDir } from '../model/ops';
import type { House, Point } from '../model/types';
import { compassName, planBearing } from '../model/north';
import { JOIST } from '../model/defaults';
import { floorAbove, floorElevations, sortedFloors } from '../model/levels';
import { detectRooms } from '../model/rooms';
import { outerFace, outwardNormal, wallPolygons } from '../model/wallgeom';
import { roofModel, extendedWallTop } from '../model/roof';
import { bboxOf, LW, type Drawing, type Prim } from './primitives';
import { withStairOpenings } from '../model/stairpass';
import { floorToFloor } from '../model/levels';
import { isWindowPass, tallWindows } from '../model/tallwindow';
import { chimneys } from '../model/chimney';
import { roofZAt } from '../model/roof';
import { isShaped, insetConvex, shapeOutline, windowLayout } from '../model/windowstyle';

export type Side = 'soder' | 'norr' | 'oster' | 'vaster';

export const SIDES: { id: Side; label: string; toViewer: Point; right: Point }[] = [
  { id: 'soder', label: 'Fasad mot söder', toViewer: { x: 0, y: 1 }, right: { x: 1, y: 0 } },
  { id: 'oster', label: 'Fasad mot öster', toViewer: { x: 1, y: 0 }, right: { x: 0, y: -1 } },
  { id: 'norr', label: 'Fasad mot norr', toViewer: { x: 0, y: -1 }, right: { x: -1, y: 0 } },
  { id: 'vaster', label: 'Fasad mot väster', toViewer: { x: -1, y: 0 }, right: { x: 0, y: 1 } },
];

/** Fasadens namn efter väderstreck, med hänsyn till var norr är */
export function sideLabel(house: House, side: Side) {
  const S = SIDES.find((s) => s.id === side)!;
  return `Fasad mot ${compassName(planBearing(house, S.toViewer))}`;
}

const fmtLevel = (mm: number) => `${mm < 0 ? '−' : '+'}${(Math.abs(mm) / 1000).toFixed(2).replace('.', ',')}`;

export function buildElevation(house: House, side: Side, scale: number): Drawing {
  const S = SIDES.find((s) => s.id === side)!;
  const P = (n: number) => n * scale;
  const prims: Prim[] = [];
  const h = (p: Point) => dot(p, S.right);
  const elev = floorElevations(house);

  let minH = Infinity;
  let maxH = -Infinity;
  let maxWall = 0;
  const wallRects: Prim[] = [];
  const openingPrims: Prim[] = [];

  const levels: { y: number; label: string }[] = [];
  const roofForWalls = roofModel(house);
  for (const floor0 of sortedFloors(house)) {
    // Med automatiska öppningar (höga fönster som fortsätter från våningen under)
    const floor = withStairOpenings(house, floor0);
  const base = elev.get(floor.id) ?? 0;
  const under = base < 0; // källare: under mark, ritas streckad
  const rooms = detectRooms(floor);
  const polys = wallPolygons(floor);
  levels.push({ y: -base, label: `${base === 0 ? '±0,00' : fmtLevel(base)} ${floor.name}` });
  for (const w of floor.walls) {
    if (w.kind !== 'yttervagg' && w.kind !== 'kallvagg') continue;
    const out = outwardNormal(w, rooms);
    const poly = polys.get(w.id);
    if (!out || !poly) continue;
    // Ta med alla ytterväggar för husets bredd, men rita bara de som vetter mot betraktaren
    const [f0, f1] = outerFace(poly, w, out);
    const h0 = Math.min(h(f0), h(f1));
    const h1 = Math.max(h(f0), h(f1));
    minH = Math.min(minH, h0);
    maxH = Math.max(maxH, h1);
    maxWall = Math.max(maxWall, base + w.height);
    if (dot(out, S.toViewer) < 0.3 || h1 - h0 < 1) continue;
    const top = -(base + w.height + Math.max(floorAbove(house, floor) ? JOIST : 0, extendedWallTop(roofForWalls, floor.id, w.a, w.b, base + w.height)));
    const pts = [
      { x: h0, y: -base },
      { x: h1, y: -base },
      { x: h1, y: top },
      { x: h0, y: top },
    ];
    if (under) {
      wallRects.push({ t: 'poly', pts, closed: true, fill: '#f2f2f2', stroke: '#000', width: LW.thin, dash: true, layer: 'FASAD' });
      continue;
    }
    // Kontur först, vit fyllning sedan – då försvinner skarvar mellan väggbitar i samma fasad
    wallRects.unshift({ t: 'poly', pts, closed: true, fill: '#000', stroke: '#000', width: LW.wall, layer: 'FASAD' });
    wallRects.push({ t: 'poly', pts, closed: true, fill: '#fff', stroke: '#fff', width: 0.12, layer: 'FASAD', cad: false });
    const u = wallDir(w);
    const tall = tallWindows(house, floor0);
    // Fortsättningen av ett högt fönster ritas ihop med fönstret på våningen under (ett obrutet fönster)
    for (const o of floor.openings.filter((x) => x.wallId === w.id && !isWindowPass(x))) {
      const c = add(w.a, mul(u, o.offset));
      const e0 = h(add(c, mul(u, -o.width / 2)));
      const e1 = h(add(c, mul(u, o.width / 2)));
      const x0 = Math.min(e0, e1);
      const x1 = Math.max(e0, e1);
      const y0 = -(base + o.sill);
      // Ett högt fönster fortsätter upp genom bjälklaget till våningen ovanför
      const tw = tall.find((t) => t.o.id === o.id);
      const y1 = -(base + Math.min(o.sill + o.height, tw?.above ? floorToFloor(floor) + tw.upperHeight : w.height));
      const rect = (a: number, b: number, c2: number, d: number, width: number, fill?: string): Prim => ({
        t: 'poly',
        pts: [
          { x: a, y: b },
          { x: c2, y: b },
          { x: c2, y: d },
          { x: a, y: d },
        ],
        closed: true,
        fill,
        stroke: '#000',
        width,
        layer: 'FASAD',
      });
      const f = 60;
      if (isShaped(o)) {
        // Formfönster: konturen och karmens insida
        const X = (s: number) => x0 + ((x1 - x0) * s) / o.width;
        const outline = shapeOutline(o);
        const pts = outline.map(([s, z]) => ({ x: X(s), y: -(base + o.sill + z) }));
        openingPrims.push({ t: 'poly', pts, closed: true, fill: '#eef3f7', stroke: '#000', width: LW.medium, layer: 'FASAD' });
        openingPrims.push({ t: 'poly', pts: insetConvex(outline, f).map(([s, z]) => ({ x: X(s), y: -(base + o.sill + z) })), closed: true, stroke: '#000', width: LW.thin, layer: 'FASAD' });
        if (o.shape !== 'rund') openingPrims.push({ t: 'line', a: { x: x0 - 30, y: y0 + 20 }, b: { x: x1 + 30, y: y0 + 20 }, width: LW.medium, layer: 'FASAD' });
      } else if (o.kind === 'fonster') {
        openingPrims.push(rect(x0, y0, x1, y1, LW.medium, '#eef3f7'));
        openingPrims.push(rect(x0 + f, y0 - f, x1 - f, y1 + f, LW.thin));
        // Mittposter mellan bågarna och spröjs
        const lay = windowLayout(o, f);
        const X = (s: number) => x0 + ((x1 - x0) * s) / o.width;
        for (const s of lay.posts) openingPrims.push({ t: 'line', a: { x: X(s), y: y0 - f }, b: { x: X(s), y: y1 + f }, width: LW.thin, layer: 'FASAD' });
        for (const s of lay.vbars) openingPrims.push({ t: 'line', a: { x: X(s), y: y0 - f }, b: { x: X(s), y: y1 + f }, width: LW.hair, layer: 'FASAD' });
        for (const z of lay.hbars)
          if (-(base + z) < y0 - f && -(base + z) > y1 + f) openingPrims.push({ t: 'line', a: { x: x0 + f, y: -(base + z) }, b: { x: x1 - f, y: -(base + z) }, width: LW.hair, layer: 'FASAD' });
        // Fönsterbleck
        openingPrims.push({ t: 'line', a: { x: x0 - 30, y: y0 + 20 }, b: { x: x1 + 30, y: y0 + 20 }, width: LW.medium, layer: 'FASAD' });
      } else if (o.kind === 'oppning') {
        openingPrims.push(rect(x0, y0, x1, y1, LW.medium, '#ffffff'));
      } else if (o.kind === 'garageport') {
        openingPrims.push(rect(x0, y0, x1, y1, LW.medium, '#f4efe7'));
        // Takskjutport: liggande sektioner
        for (let yy = y0 - 530; yy > y1 + 100; yy -= 530) openingPrims.push({ t: 'line', a: { x: x0, y: yy }, b: { x: x1, y: yy }, width: LW.thin, layer: 'FASAD' });
      } else if (o.kind === 'skjutdorr') {
        const glass = (o.model ?? 'glas') === 'glas';
        openingPrims.push(rect(x0, y0, x1, y1, LW.medium, glass ? '#eef3f7' : '#f4efe7'));
        openingPrims.push({ t: 'line', a: { x: (x0 + x1) / 2, y: y0 }, b: { x: (x0 + x1) / 2, y: y1 }, width: LW.thin, layer: 'FASAD' });
        openingPrims.push(rect(x0 + f, y0 - f, x1 - f, y1 + f, LW.thin));
      } else {
        openingPrims.push(rect(x0, y0, x1, y1, LW.medium, '#f4efe7'));
        openingPrims.push(rect(x0 + f, y0, x1 - f, y1 + f, LW.thin));
        const hx = o.hingeAtStart ? x1 - f - 80 : x0 + f + 80;
        openingPrims.push({ t: 'line', a: { x: hx, y: -(base + 1000) }, b: { x: hx + (o.hingeAtStart ? -120 : 120), y: -(base + 1000) }, width: LW.medium, layer: 'FASAD' });
      }
    }
  }
  }
  if (!Number.isFinite(minH)) return { prims: [], bbox: { minX: 0, minY: -1000, maxX: 1000, maxY: 0 } };

  // Tak: takmotorns ytor projicerade på fasadplanet, de bortersta först (målarens algoritm)
  const roof = roofModel(house);
  const roofPrims: Prim[] = [];
  if (roof) {
    const depth = (pts: { x: number; y: number }[]) => pts.reduce((sum, p) => sum + dot(p, S.toViewer), 0) / pts.length;
    const sorted = roof.polys.slice().sort((p, q) => depth(p.pts) - depth(q.pts));
    for (const poly of sorted) {
      const pts = poly.pts.map((p) => ({ x: h(p), y: -p.z }));
      let area = 0;
      for (let i = 0; i < pts.length; i++) area += pts[i].x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * pts[i].y;
      if (Math.abs(area) < 1000) {
        // Ytan ses från kanten – rita den som en takprofil (linje)
        roofPrims.push({ t: 'poly', pts, closed: true, stroke: '#000', width: LW.wall, layer: 'TAK' });
        continue;
      }
      roofPrims.push({ t: 'poly', pts, closed: true, fill: poly.kind === 'roof' ? '#d9d9d9' : '#fff', stroke: '#000', width: LW.medium, layer: poly.kind === 'roof' ? 'TAK' : 'FASAD' });
      minH = Math.min(minH, ...pts.map((p) => p.x));
      maxH = Math.max(maxH, ...pts.map((p) => p.x));
    }
    const t = roof.settings.type;
    levels.push({ y: -roof.eave, label: `${fmtLevel(roof.eave)} ${t === 'platt' ? 'Vägg ök' : 'Takfot'}` });
    if (roof.ridge - roof.eave > 200)
      levels.push({ y: -roof.ridge, label: `${fmtLevel(roof.ridge)} ${t === 'pulpet' ? 'Högsta punkt' : t === 'platt' ? 'Takkant' : 'Nock'}` });
  } else {
    levels.push({ y: -maxWall, label: `${fmtLevel(maxWall)} Vägg ök` });
  }

  // Skorstenar ovanför taket: den del som syns över takytan framför skorstenen
  const chimneyPrims: Prim[] = [];
  for (const c of chimneys(house)) {
    if (c.roofZ === null) continue;
    let front = c.roofZ;
    for (let d = 200; d < 30000; d += 200) {
      const z = roofZAt(roof, add(c.center, mul(S.toViewer, d)), c.roofZ - 4000);
      if (z !== null) front = Math.max(front, z);
    }
    if (front >= c.top) continue;
    const x = h(c.center);
    const r = c.size / 2;
    const rect = (x0: number, z0: number, x1: number, z1: number, fill: string): Prim => ({
      t: 'poly',
      pts: [
        { x: x0, y: -z0 },
        { x: x1, y: -z0 },
        { x: x1, y: -z1 },
        { x: x0, y: -z1 },
      ],
      closed: true,
      fill,
      stroke: '#000',
      width: LW.medium,
      layer: 'TAK',
    });
    chimneyPrims.push(rect(x - r, front, x + r, c.top, c.kind === 'stal' ? '#eceeef' : '#e6d6cf'));
    chimneyPrims.push(rect(x - r * 1.3, c.top, x + r * 1.3, c.top + (c.kind === 'stal' ? 120 : 60), '#cfd2d5'));
  }
  prims.push(...wallRects, ...roofPrims, ...chimneyPrims, ...openingPrims);
  // Mark
  prims.push({ t: 'line', a: { x: minH - P(12), y: 0 }, b: { x: maxH + P(12), y: 0 }, width: LW.wall, layer: 'MARK' });
  // Höjdmarkeringar till höger
  const lx = maxH + P(14);
  for (const l of levels) {
    const s = P(1.6);
    prims.push({
      t: 'poly',
      pts: [
        { x: lx, y: l.y },
        { x: lx - s, y: l.y - s * 1.4 },
        { x: lx + s, y: l.y - s * 1.4 },
      ],
      closed: true,
      fill: '#000',
      layer: 'MATT',
    });
    prims.push({ t: 'line', a: { x: lx - P(4), y: l.y }, b: { x: lx + P(4), y: l.y }, width: LW.hair, layer: 'MATT' });
    prims.push({ t: 'text', p: { x: lx + P(5), y: l.y - P(0.6) }, text: l.label, size: 2.2, layer: 'MATT' });
  }
  return { prims, bbox: bboxOf(prims, scale) };
}
