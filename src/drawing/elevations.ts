// Fasadritningar: huset sett rakt från var och en av planens fyra sidor. Namnet (mot söder osv.)
// följer var norr är (house.north).
// Koordinater: x = längs fasaden (mm), y = -höjd (mm), så att marken ligger på y = 0.
import { add, dot, mul, pointInPolygon } from '../model/geometry';
import { wallDir } from '../model/ops';
import type { House, Point } from '../model/types';
import { compassName, planBearing } from '../model/north';
import { JOIST } from '../model/defaults';
import { floorAbove, floorElevations, sortedFloors } from '../model/levels';
import { detectRooms } from '../model/rooms';
import { outerFace, outwardNormal, wallPolygons } from '../model/wallgeom';
import { roofModel, extendedWallTop } from '../model/roof';
import { bboxOf, LW, type Drawing, type Prim } from './primitives';
import { groundProfile, levelLabel } from './ground';
import { terrain } from '../model/terrain';
import { planeZ } from '../model/ceiling';
import { withStairOpenings } from '../model/stairpass';
import { floorToFloor } from '../model/levels';
import { isWindowPass, tallWindows } from '../model/tallwindow';
import { chimneys } from '../model/chimney';
import { PANEL_TOP, solarGroups } from '../model/solar';
import { BALC, builtBalconies, railOf, supportOf, type Balc } from '../model/balcony';
import { builtRoofWindows, ROOF_WINDOW_FRAME, roofWinCorners } from '../model/roofwindow';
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


export function buildElevation(house: House, side: Side, scale: number): Drawing {
  const S = SIDES.find((s) => s.id === side)!;
  const P = (n: number) => n * scale;
  const prims: Prim[] = [];
  const h = (p: Point) => dot(p, S.right);
  const elev = floorElevations(house);
  const fmtLevel = (mm: number) => levelLabel(house, mm);
  const land = terrain(house);
  // Husets främre kant mot betraktaren (där marken längs fasaden räknas) och källarväggar som syns
  let front = -Infinity;
  const underOutlines: { x0: number; x1: number; base: number; top: number; buried: boolean }[] = [];
  let lowest = 0;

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
  levels.push({ y: -base, label: `${fmtLevel(base)} ${floor.name}` });
  lowest = Math.min(lowest, base);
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
    front = Math.max(front, dot(f0, S.toViewer), dot(f1, S.toViewer));
    if (dot(out, S.toViewer) < 0.3 || h1 - h0 < 1) continue;
    const top = -(base + w.height + Math.max(floorAbove(house, floor) ? JOIST : 0, extendedWallTop(roofForWalls, floor.id, w.a, w.b, base + w.height)));
    const pts = [
      { x: h0, y: -base },
      { x: h1, y: -base },
      { x: h1, y: top },
      { x: h0, y: top },
    ];
    // En källarvägg syns om marken framför den ligger lägre än väggens överkant (suterräng)
    const buried = under && !(land && Math.min(land.at(f0), land.at(f1)) < base + w.height - 400);
    if (under) underOutlines.push({ x0: h0, x1: h1, base, top: -top, buried });
    if (buried) {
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
        if (o.leaves === 2) {
          // Pardörr: skarv på mitten och ett handtag på varje blad
          const xm = (x0 + x1) / 2;
          openingPrims.push({ t: 'line', a: { x: xm, y: y0 }, b: { x: xm, y: y1 + f }, width: LW.thin, layer: 'FASAD' });
          for (const s of [-1, 1]) openingPrims.push({ t: 'line', a: { x: xm + s * 70, y: -(base + 1000) }, b: { x: xm + s * 190, y: -(base + 1000) }, width: LW.medium, layer: 'FASAD' });
        } else {
          const hx = o.hingeAtStart ? x1 - f - 80 : x0 + f + 80;
          openingPrims.push({ t: 'line', a: { x: hx, y: -(base + 1000) }, b: { x: hx + (o.hingeAtStart ? -120 : 120), y: -(base + 1000) }, width: LW.medium, layer: 'FASAD' });
        }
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
      // Solpanelerna på den här ytan
      if (poly.kind === 'roof')
        for (const g of solarGroups(house))
          if (dot(g.n, S.toViewer) > 0.02)
            for (const p of g.on) {
              const z = pointInPolygon(p.c, poly.pts) ? planeZ(poly, p.c) : null;
              // Uppställda paneler ligger högre över taket
              if (z !== null && p.c.z - z > 0 && p.c.z - z < PANEL_TOP * 2 + (g.rack ? 400 : 0))
                roofPrims.push({ t: 'poly', pts: p.corners.map((q) => ({ x: h(q), y: -q.z })), closed: true, fill: '#3c4657', stroke: '#000', width: LW.hair, layer: 'TAK' });
            }
      // Takfönstren i den här ytan, om man ser den uppifrån
      if (poly.kind === 'roof')
        for (const w of builtRoofWindows(house))
          if (dot(w.n, S.toViewer) > 0.02 && poly.wing?.base === w.poly?.wing?.base && pointInPolygon(w.rw.at, poly.pts) && Math.abs((planeZ(poly, w.rw.at) ?? 0) - w.c.z) < 8)
            for (const [inset, fill] of [[0, '#8a8f94'], [ROOF_WINDOW_FRAME, '#eef4f8']] as const)
              roofPrims.push({ t: 'poly', pts: roofWinCorners(w, inset).map((p) => ({ x: h(p), y: -p.z })), closed: true, fill, stroke: '#000', width: LW.thin, layer: 'TAK' });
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
  // Balkonger: de som vetter mot betraktaren ritas framför fasaden, de på gavlarna sedda från sidan bakom den
  const balcPrims = (x: Balc): Prim[] => {
    const out: Prim[] = [];
    const box = (x0: number, z0: number, x1: number, z1: number, width: number, fill?: string) =>
      out.push({ t: 'poly', pts: [{ x: x0, y: -z0 }, { x: x1, y: -z0 }, { x: x1, y: -z1 }, { x: x0, y: -z1 }], closed: true, fill, stroke: '#000', width, layer: 'FASAD' });
    const hs = x.poly.map(h);
    const [x0, x1] = [Math.min(...hs), Math.max(...hs)];
    outMin = Math.min(outMin, x0);
    outMax = Math.max(outMax, x1);
    for (const { p, z0 } of x.posts) box(h(p) - BALC.post / 2, z0, h(p) + BALC.post / 2, x.under, LW.thin, '#fff');
    if (supportOf(x.b) === 'stolpar' && x.posts.length && dot(x.out, S.toViewer) > 0.3) box(x0, x.under - BALC.beam, x1, x.under, LW.thin, '#fff');
    const top = x.z + BALC.rail;
    for (const r of x.rails) {
      const [a, b] = [Math.min(h(r.a), h(r.b)), Math.max(h(r.a), h(r.b))];
      if (b - a < 100) continue;
      box(a - 25, top - 40, b + 25, top, LW.thin, '#fff');
      const n = Math.max(1, railOf(x.b) === 'glas' ? Math.ceil((b - a) / 1300) : Math.round((b - a) / 110));
      for (let i = 0; i <= n; i++) {
        const s = a + ((b - a) * i) / n;
        out.push({ t: 'line', a: { x: s, y: -x.z }, b: { x: s, y: -(top - 40) }, width: railOf(x.b) === 'glas' ? LW.thin : LW.hair, layer: 'FASAD' });
      }
    }
    box(x0, x.under, x1, x.z, LW.medium, '#fff');
    return out;
  };
  let outMin = minH;
  let outMax = maxH;
  const balcs = builtBalconies(house);
  const facing = (x: Balc) => dot(x.out, S.toViewer);
  const sideBalcs = balcs.filter((x) => Math.abs(facing(x)) <= 0.3).flatMap(balcPrims);
  const frontBalcs = balcs.filter((x) => facing(x) > 0.3).flatMap(balcPrims);
  prims.push(...sideBalcs, ...wallRects, ...roofPrims, ...chimneyPrims, ...openingPrims, ...frontBalcs);
  // Mark: följer lutningen längs fasaden. Det som ligger under marken döljs, och källarens väggar ritas streckade.
  const prof = Number.isFinite(front) ? groundProfile(house, mul(S.toViewer, front), S.right, outMin - Math.max(P(12), 4000), outMax + Math.max(P(12), 4000), [[minH, maxH]]) : null;
  if (prof) {
    const yb = -lowest + 1500;
    const L = prof.line;
    prims.push({ t: 'poly', pts: [...L, { x: L[L.length - 1].x, y: yb }, { x: L[0].x, y: yb }], closed: true, fill: '#fff', layer: 'MARK', cad: false });
    // Markens höjd längs fasaden i punkten x
    const gAt = (x: number) => {
      for (let i = 0; i + 1 < L.length; i++)
        if (x >= L[i].x && x <= L[i + 1].x) return -(L[i].y + ((L[i + 1].y - L[i].y) * (x - L[i].x)) / Math.max(1e-6, L[i + 1].x - L[i].x));
      return 0;
    };
    const dashed = (a: Point, b: Point): Prim => ({ t: 'line', a, b, width: LW.thin, dash: true, layer: 'FASAD' });
    for (const o of underOutlines) {
      if (o.buried) {
        prims.push({ t: 'poly', pts: [{ x: o.x0, y: -o.base }, { x: o.x1, y: -o.base }, { x: o.x1, y: -o.top }, { x: o.x0, y: -o.top }], closed: true, stroke: '#000', width: LW.thin, dash: true, layer: 'FASAD' });
        continue;
      }
      // Källarvägg som delvis syns: bara det som ligger under marken ritas streckat
      for (const x of [o.x0, o.x1]) {
        const g = Math.min(gAt(x), o.top);
        if (g > o.base + 20) prims.push(dashed({ x, y: -o.base }, { x, y: -g }));
      }
      if (Math.max(gAt(o.x0), gAt(o.x1), gAt((o.x0 + o.x1) / 2)) > o.base + 20) prims.push(dashed({ x: o.x0, y: -o.base }, { x: o.x1, y: -o.base }));
    }
    prims.push({ t: 'poly', pts: L, closed: false, stroke: '#000', width: LW.wall, layer: 'MARK' });
    if (prof.natural) {
      prims.push({ t: 'poly', pts: prof.natural, closed: false, stroke: '#000', width: LW.thin, dash: true, layer: 'MARK' });
      const lb = prof.label;
      if (lb) prims.push({ t: 'text', p: { x: lb.p.x, y: lb.p.y + (lb.below ? P(3) : -P(1)) }, text: 'befintlig mark', size: 2, anchor: 'middle', layer: 'MARK' });
    }
  } else prims.push({ t: 'line', a: { x: outMin - P(12), y: 0 }, b: { x: outMax + P(12), y: 0 }, width: LW.wall, layer: 'MARK' });
  // Höjdmarkeringar till höger
  const lx = prof ? Math.max(outMax + P(14), prof.line[prof.line.length - 1].x + P(3)) : outMax + P(14);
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
