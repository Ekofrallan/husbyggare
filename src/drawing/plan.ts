import { zoneSegments } from '../model/rooms';
// Planritning: väggar, öppningar, rumstexter, invändiga rumsmått och måttkedjor på utsidan.
import { formatArea } from '../editor/format';
import { isConcrete, isOuterKind } from '../model/types';
import { shiftedWall } from '../model/wallshift';
import { foundationPoly, plintPoints } from '../model/foundations';
import { add, dot, leftNormal, mul, pointInPolygon } from '../model/geometry';
import { wallDir } from '../model/ops';
import type { Room } from '../model/rooms';
import type { Floor, House, Opening, PlanText, Point, Wall } from '../model/types';
import { arrowHead, arrowStart, TEXT_PAPER, textH, textLines } from '../model/planText';
import { floorAbove, floorBelow, floorToFloor, sortedFloors, stairGeometry } from '../model/levels';
import { furnCorners, scaledLines, scaledParts, toPlan } from '../model/furniture';
import { outerFace, outwardNormal, wallPolygons } from '../model/wallgeom';
import { withStairOpenings } from '../model/stairpass';
import { BALC, balconies, builtBalconies } from '../model/balcony';
import { roofWindows } from '../model/roofwindow';
import { windowVoids } from '../model/tallwindow';
import { chimneyOutline, chimneysThrough } from '../model/chimney';
import { EDGE_COLOR, ISLAND_COLOR, pavingMat, pavingShape, pavingSorted } from '../model/paving';
import { furnDef } from '../model/furniture';
import { bboxOf, LW, type Drawing, type Prim } from './primitives';

export function buildPlanDrawing(floor0: Floor, rooms: Room[], scale: number, house?: House, opts: { furniture?: boolean; marks?: Map<string, string>; roomNos?: Map<string, string> } = {}): Drawing {
  // Automatiska öppningar där en trappa kommer upp genom en vägg
  const floor = house ? withStairOpenings(house, floor0) : floor0;
  const prims: Prim[] = [];
  const polys = wallPolygons(floor);
  const P = (paperMm: number) => paperMm * scale; // pappers-mm → modell-mm

  // Väggar: kontur först, fyllning sedan (döljer skarvar mellan väggar)
  const sorted = floor.walls.slice().sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'innervagg' ? -1 : 1));
  // Egna grunder: streckad kontur (plintar som små kvadrater)
  if (house && sortedFloors(house)[0]?.id === floor.id)
    for (const f of floor.foundations ?? []) {
      prims.push({ t: 'poly', pts: foundationPoly(f), closed: true, stroke: '#000', width: LW.hair, dash: true, layer: 'MARK' });
      if (f.kind === 'plintar')
        for (const p of plintPoints(f))
          prims.push({ t: 'poly', pts: [{ x: p.x - 150, y: p.y - 150 }, { x: p.x + 150, y: p.y - 150 }, { x: p.x + 150, y: p.y + 150 }, { x: p.x - 150, y: p.y + 150 }], closed: true, stroke: '#000', width: LW.hair, layer: 'MARK' });
    }
  // Zongränser: tunn streckad linje (ingen vägg) – väggarna ritas ovanpå ändarna
  for (const z of zoneSegments(floor)) prims.push({ t: 'line', a: z.a, b: z.b, width: LW.hair, dash: true, layer: 'MARK' });
  for (const w of sorted) {
    const poly = polys.get(w.id);
    if (poly) prims.push({ t: 'poly', pts: poly, closed: true, fill: '#000', stroke: '#000', width: LW.wall, layer: layerOf(w), join: 'round' });
  }
  for (const w of sorted) {
    const poly = polys.get(w.id);
    if (!poly) continue;
    const fill = isConcrete(w) ? '#6e6e6e' : w.kind === 'yttervagg' ? '#8a8a8a' : w.kind === 'kallvagg' ? '#b0b0b0' : w.kind === 'racke' || w.kind === 'oppen' ? '#ffffff' : '#c4c4c4';
    // Tunn kant i samma färg täcker hårfina skarvar mellan väggbitar i PDF-läsare
    prims.push({ t: 'poly', pts: poly, closed: true, fill, stroke: fill, width: 0.12, layer: layerOf(w), join: 'round', cad: false });
  }

  // Öppningar
  for (const o of floor.openings) {
    const w = floor.walls.find((x) => x.id === o.wallId);
    if (w) prims.push(...openingPrims(o, shiftedWall(floor, w), P));
  }

  // Trappor upp och trapphål från våningen under
  if (house) prims.push(...stairPrims(house, floor, P));

  // Träd, buskar och bilar ritas alltid (de hör till tomten), övriga möbler bara när de ska med
  prims.push(...furniturePrims(floor, opts.furniture === false));

  // Luftrum: streckat kryss över öppningen i bjälklaget
  for (const r of rooms.filter((x) => x.type === 'luftrum')) {
    const xs = r.inner.map((p) => p.x);
    const ys = r.inner.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    prims.push({ t: 'line', a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, width: LW.hair, dash: true, layer: 'OPPNING' });
    prims.push({ t: 'line', a: { x: x0, y: y1 }, b: { x: x1, y: y0 }, width: LW.hair, dash: true, layer: 'OPPNING' });
  }

  // Öppet schakt längs höga fönster från våningen under: streckad kontur med kryss
  if (house)
    for (const v of windowVoids(house, floorBelow(house, floor0))) {
      prims.push({ t: 'poly', pts: v, closed: true, width: LW.hair, dash: true, layer: 'OPPNING' });
      prims.push({ t: 'line', a: v[0], b: v[2], width: LW.hair, dash: true, layer: 'OPPNING' });
      prims.push({ t: 'line', a: v[1], b: v[3], width: LW.hair, dash: true, layer: 'OPPNING' });
    }

  // Uppfarter (ritas tidigt så att huset hamnar ovanpå)
  const ground: Prim[] = [];
  for (const pv of pavingSorted(floor0.paving)) {
    const s = pavingShape(pv);
    ground.push({ t: 'poly', pts: s.outer, closed: true, fill: pavingMat(pv.mat).color, stroke: pavingMat(pv.mat).color, width: LW.hair, layer: 'MARK' });
    for (const h of s.holes) ground.push({ t: 'poly', pts: h, closed: true, fill: ISLAND_COLOR, stroke: '#000', width: LW.hair, layer: 'MARK' });
    if (pv.edge !== false) for (const l of s.edges) ground.push({ t: 'poly', pts: l, closed: false, stroke: EDGE_COLOR, width: LW.medium, layer: 'MARK' });
  }
  prims.unshift(...ground);

  // Skorstenar från eldstäder på våningarna under: fylld kontur med ett streck
  if (house)
    for (const c of chimneysThrough(house, floor0)) {
      const o = chimneyOutline(c);
      prims.push({ t: 'poly', pts: o, closed: true, fill: '#d9d4cc', stroke: '#000', width: LW.medium, layer: 'VAGG_YTTER' });
      prims.push({ t: 'line', a: o[0], b: o[Math.floor(o.length / 2)], width: LW.thin, layer: 'VAGG_YTTER' });
    }

  // Rumstexter
  for (const r of rooms) {
    prims.push({ t: 'text', p: { x: r.label.x, y: r.label.y - P(0.6) }, text: opts.roomNos?.has(r.key) ? `${opts.roomNos.get(r.key)} ${r.name}` : r.name, size: 3, anchor: 'middle', bold: true, layer: 'TEXT' });
    prims.push({ t: 'text', p: { x: r.label.x, y: r.label.y + P(3.4) }, text: formatArea(r.area), size: 2.5, anchor: 'middle', layer: 'TEXT' });
  }

  // Balkonger: golvet med räcke och area. De på våningen ovanför ritas streckade, med stolparna.
  for (const x of house ? builtBalconies(house) : []) {
    if (x.floor.id === floor0.id) {
      const [p0, p1, p2, p3] = x.poly;
      prims.push({ t: 'poly', pts: x.poly, closed: true, fill: '#fff', stroke: '#000', width: LW.thin, layer: 'VAGG_YTTER' });
      for (let d = 145; d < x.b.depth; d += 145) {
        const k = d / x.b.depth;
        const on = (a: Point, b: Point) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
        prims.push({ t: 'line', a: on(p0, p3), b: on(p1, p2), width: 0.08, color: '#999', layer: 'MARK' });
      }
      for (const r of x.rails) prims.push({ t: 'line', a: r.a, b: r.b, width: LW.medium, layer: 'VAGG_INNER' });
      const c = { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 };
      const [hw, hh] = [P(8), P(3.4)];
      prims.push(
        { t: 'poly', pts: [{ x: c.x - hw, y: c.y - hh }, { x: c.x + hw, y: c.y - hh }, { x: c.x + hw, y: c.y + hh }, { x: c.x - hw, y: c.y + hh }], closed: true, fill: '#fff', layer: 'TEXT', cad: false },
        { t: 'text', p: { x: c.x, y: c.y - P(0.4) }, text: 'Balkong', size: 2.5, anchor: 'middle', bold: true, layer: 'TEXT' },
        { t: 'text', p: { x: c.x, y: c.y + P(2.6) }, text: formatArea(x.area), size: 2.2, anchor: 'middle', layer: 'TEXT' },
      );
    } else if (x.floor.level === floor0.level + 1) {
      prims.push({ t: 'poly', pts: x.poly, closed: true, stroke: '#000', width: LW.hair, dash: true, layer: 'MARK' });
      const r = BALC.post / 2;
      for (const { p } of x.posts) prims.push({ t: 'poly', pts: [{ x: p.x - r, y: p.y - r }, { x: p.x + r, y: p.y - r }, { x: p.x + r, y: p.y + r }, { x: p.x - r, y: p.y + r }], closed: true, fill: '#000', layer: 'VAGG_YTTER' });
    }
  }
  prims.push(...roomDimPrims(rooms, P));
  prims.push(...dimensionPrims(floor, rooms, polys, P, house ? balconyPolys(house, floor0) : []));
  // Beteckningar (F1, D1 …) vid fönster och dörrar, som i förteckningen
  if (opts.marks)
    for (const o of floor0.openings) {
      const mark = opts.marks.get(o.id);
      const w = floor.walls.find((x) => x.id === o.wallId);
      if (mark && w) prims.push(...markPrims(mark, o, shiftedWall(floor, w), rooms, P));
    }
  // Takfönster: streckade, för de sitter ovanför snittet
  for (const w of house ? roofWindows(house) : []) {
    if (w.floor.id !== floor0.id || w.problem) continue;
    prims.push({ t: 'poly', pts: w.hole, closed: true, stroke: '#000', width: LW.thin, dash: true, layer: 'OPPNING' });
    for (const [i, j] of [[0, 2], [1, 3]]) prims.push({ t: 'line', a: w.hole[i], b: w.hole[j], width: LW.hair, dash: true, layer: 'OPPNING' });
    const mark = opts.marks?.get(w.rw.id);
    if (mark) {
      const c = w.rw.at;
      const [hw, hh] = [P(1.2 + mark.length * 0.62), P(1.5)];
      prims.push(
        { t: 'poly', pts: [{ x: c.x - hw, y: c.y - hh }, { x: c.x + hw, y: c.y - hh }, { x: c.x + hw, y: c.y + hh }, { x: c.x - hw, y: c.y + hh }], closed: true, fill: '#fff', stroke: '#000', width: LW.hair, layer: 'TEXT' },
        { t: 'text', p: { x: c.x, y: c.y + P(0.72) }, text: mark, size: 2, anchor: 'middle', bold: true, layer: 'TEXT' },
      );
    }
  }
  // Egna mått (måttbandet) och egna texter med pilar
  for (const m of floor0.measures ?? []) prims.push(...measurePrims(m.a, m.b, P));
  for (const t of floor0.texts ?? []) prims.push(...textPrims(t, scale));
  return { prims, bbox: bboxOf(prims, scale) };
}

const layerOf = (w: Wall) => (isOuterKind(w.kind) ? 'VAGG_YTTER' : 'VAGG_INNER');

/** Beteckningen i en liten ruta: utanför ytterväggen (innanför måttkedjan), annars på sidan dörren inte slår upp mot */
function markPrims(mark: string, o: Opening, w: Wall, rooms: Room[], P: (n: number) => number): Prim[] {
  const u = wallDir(w);
  const n = isOuterKind(w.kind) ? (outwardNormal(w, rooms) ?? leftNormal(u)) : mul(leftNormal(u), -o.swing);
  const hw = P(0.7 + mark.length * 0.6);
  const hh = P(1.4);
  // Avståndet från väggen till rutans mitt beror på åt vilket håll väggen går
  const d = w.thickness / 2 + P(0.9) + Math.abs(n.x) * hw + Math.abs(n.y) * hh;
  const c = add(add(w.a, mul(u, o.offset)), mul(n, d));
  const box = [{ x: c.x - hw, y: c.y - hh }, { x: c.x + hw, y: c.y - hh }, { x: c.x + hw, y: c.y + hh }, { x: c.x - hw, y: c.y + hh }];
  return [
    { t: 'poly', pts: box, closed: true, fill: '#fff', stroke: '#000', width: LW.hair, layer: 'TEXT' },
    { t: 'text', p: { x: c.x, y: c.y + P(0.72) }, text: mark, size: 2, anchor: 'middle', bold: true, layer: 'TEXT' },
  ];
}

function openingPrims(o: Opening, w: Wall, P: (n: number) => number): Prim[] {
  const out: Prim[] = [];
  const u = wallDir(w);
  const n = leftNormal(u);
  const c = add(w.a, mul(u, o.offset));
  const hw = o.width / 2;
  const ht = w.thickness / 2;
  const at = (su: number, sn: number) => add(c, add(mul(u, su * hw), mul(n, sn * ht)));
  // Vit lucka över väggen (lite bredare än väggen så att konturen försvinner)
  const g = ht + P(0.4);
  const gap = [add(c, add(mul(u, -hw), mul(n, -g))), add(c, add(mul(u, hw), mul(n, -g))), add(c, add(mul(u, hw), mul(n, g))), add(c, add(mul(u, -hw), mul(n, g)))];
  out.push({ t: 'poly', pts: gap, closed: true, fill: '#fff', layer: 'OPPNING' });
  // Smygar
  out.push({ t: 'line', a: at(-1, -1), b: at(-1, 1), width: LW.medium, layer: 'OPPNING' });
  out.push({ t: 'line', a: at(1, -1), b: at(1, 1), width: LW.medium, layer: 'OPPNING' });

  if (o.kind === 'fonster') {
    out.push({ t: 'line', a: at(-1, -1), b: at(1, -1), width: LW.thin, layer: 'OPPNING' });
    out.push({ t: 'line', a: at(-1, 1), b: at(1, 1), width: LW.thin, layer: 'OPPNING' });
    out.push({ t: 'line', a: at(-1, 0.15), b: at(1, 0.15), width: LW.thin, layer: 'OPPNING' });
    out.push({ t: 'line', a: at(-1, -0.15), b: at(1, -0.15), width: LW.thin, layer: 'OPPNING' });
  } else if (o.kind === 'oppning') {
    // Bara smygarna
  } else if (o.kind === 'garageport') {
    out.push({ t: 'line', a: at(-1, 0), b: at(1, 0), width: LW.medium, dash: true, layer: 'OPPNING' });
  } else if (o.kind === 'skjutdorr') {
    // Två förskjutna dörrblad och en pil åt öppningshållet
    const dirSign = o.hingeAtStart ? -1 : 1;
    if (o.model === 'vagghangd') {
      const off = o.swing * 1.25;
      out.push({ t: 'line', a: at(-1.05, off), b: at(1.05, off), width: LW.wall, layer: 'OPPNING' });
    } else {
      out.push({ t: 'line', a: at(-1, 0.2), b: at(0.08, 0.2), width: LW.medium, layer: 'OPPNING' });
      out.push({ t: 'line', a: at(-0.08, -0.2), b: at(1, -0.2), width: LW.medium, layer: 'OPPNING' });
    }
    out.push({ t: 'line', a: at(dirSign * 0.15, 0.6), b: at(dirSign * 0.75, 0.6), width: LW.hair, layer: 'OPPNING' });
  } else if (o.leaves === 2) {
    // Pardörr: två blad från var sin karmsida som möts på mitten
    for (const hingeSide of [-1, 1]) {
      const H = at(hingeSide, o.swing);
      const C = at(0, o.swing);
      const O = add(H, mul(n, (o.swing * o.width) / 2));
      out.push({ t: 'line', a: H, b: O, width: LW.medium, layer: 'OPPNING' });
      out.push({ t: 'arc', c: H, r: o.width / 2, from: O, to: C, width: LW.hair, layer: 'OPPNING' });
    }
  } else {
    const hingeSide = o.hingeAtStart ? -1 : 1;
    const H = at(hingeSide, o.swing);
    const C = at(-hingeSide, o.swing);
    const O = add(H, mul(n, o.swing * o.width));
    out.push({ t: 'line', a: H, b: O, width: LW.medium, layer: 'OPPNING' });
    out.push({ t: 'arc', c: H, r: o.width, from: O, to: C, width: LW.hair, layer: 'OPPNING' });
  }
  return out;
}

/**
 * Invändiga mått (rumsmått): längden på varje vägg inne i rummet, skriven längs väggen på insidan –
 * mått mellan färdiga väggytor, i mm.
 */
function roomDimPrims(rooms: Room[], P: (n: number) => number): Prim[] {
  const out: Prim[] = [];
  for (const r of rooms) {
    if (r.type === 'luftrum' || r.type === 'ute' || r.area < 1.5) continue;
    const pts = r.inner;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      if (r.railEdges?.[i] || r.zoneEdges?.[i]) continue;
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 900) continue;
      const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      // Inåt i rummet (konturen kan gå åt båda hållen)
      let nn = { x: -u.y, y: u.x };
      if (!pointInPolygon(add(m, mul(nn, P(3))), pts)) nn = mul(nn, -1);
      if (!pointInPolygon(add(m, mul(nn, P(3))), pts)) continue;
      // Texten läses nerifrån eller från höger (som på en ritning)
      let ang = (Math.atan2(u.y, u.x) * 180) / Math.PI;
      if (ang > 90) ang -= 180;
      if (ang <= -90) ang += 180;
      const vertical = Math.abs(Math.abs(ang) - 90) < 1;
      if (vertical) ang = -90;
      const at = add(m, mul(nn, P(vertical ? 1.8 : 2.6)));
      out.push({ t: 'text', p: at, text: String(Math.round(len)), size: 1.8, anchor: 'middle', rotate: ang, color: '#444', layer: 'MATT' });
    }
  }
  return out;
}

/** En sida av huset med måttkedja: punkter längs sidan (x eller y) där hörn och öppningar sitter */
export interface DimSide {
  horizontal: boolean;
  /** Husets ytterkant på den här sidan (y för vågräta, x för lodräta) */
  base: number;
  /** Utåt: -1 = uppåt/vänster, 1 = nedåt/höger */
  dir: number;
  lo: number;
  hi: number;
  /** Hörn och öppningskanter längs sidan, sorterade */
  xs: number[];
}

/** Balkongerna på våningen och de ovanför: måttkedjorna läggs utanför dem */
export const balconyPolys = (house: House, floor: Floor): Point[][] =>
  balconies(house).filter((x) => !x.problem && (x.floor.id === floor.id || x.floor.level === floor.level + 1)).map((x) => x.poly);

/** Hur mycket längre ut (mm) måttkedjan på en sida ska ligga för att gå fri från balkongerna */
export function dimPush(s: DimSide, polys: Point[][]): number {
  let out = 0;
  for (const poly of polys) {
    const along = poly.map((p) => (s.horizontal ? p.x : p.y));
    if (Math.max(...along) <= s.lo + 50 || Math.min(...along) >= s.hi - 50) continue;
    for (const p of poly) out = Math.max(out, s.dir * ((s.horizontal ? p.y : p.x) - s.base));
  }
  return out;
}

/** Måttkedjornas punkter på husets fyra sidor (hörn och öppningar på ytterväggarna) */
export function outerDimSides(floor: Floor, rooms: Room[], polys: Map<string, Point[]>): DimSide[] {
  const res: DimSide[] = [];
  const all = [...polys.values()].flat();
  if (!all.length) return res;
  const minX = Math.min(...all.map((p) => p.x));
  const maxX = Math.max(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y));
  const maxY = Math.max(...all.map((p) => p.y));

  const sides: { normal: Point; horizontal: boolean; base: number; dir: number; lo: number; hi: number }[] = [
    { normal: { x: 0, y: -1 }, horizontal: true, base: minY, dir: -1, lo: minX, hi: maxX },
    { normal: { x: 0, y: 1 }, horizontal: true, base: maxY, dir: 1, lo: minX, hi: maxX },
    { normal: { x: -1, y: 0 }, horizontal: false, base: minX, dir: -1, lo: minY, hi: maxY },
    { normal: { x: 1, y: 0 }, horizontal: false, base: maxX, dir: 1, lo: minY, hi: maxY },
  ];

  for (const s of sides) {
    const coord = (p: Point) => (s.horizontal ? p.x : p.y);
    const marks: number[] = [s.lo, s.hi];
    for (const w of floor.walls) {
      if (!isOuterKind(w.kind)) continue;
      const out_ = outwardNormal(w, rooms);
      if (!out_ || dot(out_, s.normal) < 0.7) continue;
      const poly = polys.get(w.id);
      if (!poly) continue;
      const [f0, f1] = outerFace(poly, w, out_);
      marks.push(coord(f0), coord(f1));
      const u = wallDir(w);
      for (const o of floor.openings.filter((x) => x.wallId === w.id)) {
        const c = add(w.a, mul(u, o.offset));
        marks.push(coord(add(c, mul(u, -o.width / 2))), coord(add(c, mul(u, o.width / 2))));
      }
    }
    res.push({ horizontal: s.horizontal, base: s.base, dir: s.dir, lo: s.lo, hi: s.hi, xs: dedupe(marks.filter((m) => m >= s.lo - 1 && m <= s.hi + 1)) });
  }
  return res;
}

/** Måttkedjor på husets fyra sidor: en kedja med hörn och öppningar, och ett totalmått */
function dimensionPrims(floor: Floor, rooms: Room[], polys: Map<string, Point[]>, P: (n: number) => number, clear: Point[][] = []): Prim[] {
  const out: Prim[] = [];
  for (const s of outerDimSides(floor, rooms, polys)) {
    const push = dimPush(s, clear);
    const line1 = s.base + s.dir * (push + P(9));
    const line2 = s.base + s.dir * (push + P(17));
    if (s.xs.length > 2) out.push(...dimChain(s.xs, line1, s.horizontal, s.base, s.dir, P));
    out.push(...dimChain([s.lo, s.hi], line2, s.horizontal, s.base, s.dir, P));
  }
  return out;
}

function dedupe(v: number[]) {
  const s = v.slice().sort((a, b) => a - b);
  const out: number[] = [];
  for (const x of s) if (!out.length || x - out[out.length - 1] > 1) out.push(x);
  return out;
}

/** En måttlinje med snedstreck vid varje mått och värden i mm */
/** Ett eget mått: måttlinje med snedstreck i ändarna och längden (mm) ovanför, i linjens riktning */
function measurePrims(a: Point, b: Point, P: (n: number) => number): Prim[] {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L < 1) return [];
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
  // Normalen åt "uppåt" i läsriktningen; texten vänds så att den aldrig står upp och ner
  let ang = (Math.atan2(u.y, u.x) * 180) / Math.PI;
  if (ang > 90.01 || ang <= -90) ang += ang > 0 ? -180 : 180;
  const r = (ang * Math.PI) / 180;
  const up = { x: Math.sin(r), y: -Math.cos(r) };
  const d = P(1.1);
  // Snedstrecket: 45° mot linjen
  const sl = { x: (u.x - u.y) * Math.SQRT1_2 * d, y: (u.y + u.x) * Math.SQRT1_2 * d };
  const out: Prim[] = [{ t: 'line', a, b, width: LW.hair, layer: 'MATT' }];
  for (const p of [a, b]) out.push({ t: 'line', a: { x: p.x - sl.x, y: p.y - sl.y }, b: { x: p.x + sl.x, y: p.y + sl.y }, width: LW.medium, layer: 'MATT' });
  const mid = { x: (a.x + b.x) / 2 + up.x * P(0.9), y: (a.y + b.y) / 2 + up.y * P(0.9) };
  out.push({ t: 'text', p: mid, text: String(Math.round(L)), size: 2, anchor: 'middle', rotate: ang || undefined, layer: 'MATT' });
  return out;
}

/** En egen text (en rad per textrad) och dess pil */
function textPrims(t: PlanText, scale: number): Prim[] {
  const out: Prim[] = [];
  const size = TEXT_PAPER[t.size ?? 'm'];
  const h = textH(t, scale);
  const lines = textLines(t);
  const y0 = t.at.y - ((lines.length - 1) * 1.25 * h) / 2 + 0.35 * h;
  lines.forEach((l, i) => {
    if (l.trim()) out.push({ t: 'text', p: { x: t.at.x, y: y0 + i * 1.25 * h }, text: l, size, anchor: 'middle', layer: 'TEXT' });
  });
  const s = arrowStart(t, h);
  if (s && t.arrow) {
    out.push({ t: 'line', a: s, b: t.arrow, width: LW.thin, layer: 'TEXT' });
    out.push({ t: 'poly', pts: [t.arrow, ...arrowHead(s, t.arrow, h * 0.9)], closed: true, fill: '#000', stroke: '#000', width: LW.hair, layer: 'TEXT' });
  }
  return out;
}

function dimChain(xs: number[], line: number, horizontal: boolean, base: number, dir: number, P: (n: number) => number): Prim[] {
  const out: Prim[] = [];
  const pt = (along: number, across: number): Point => (horizontal ? { x: along, y: across } : { x: across, y: along });
  out.push({ t: 'line', a: pt(xs[0] - P(2), line), b: pt(xs[xs.length - 1] + P(2), line), width: LW.hair, layer: 'MATT' });
  for (const x of xs) {
    // Hjälplinje från nära huset ut förbi måttlinjen
    out.push({ t: 'line', a: pt(x, base + dir * P(2)), b: pt(x, line + dir * P(1.5)), width: LW.hair, layer: 'MATT' });
    // Snedstreck 45°
    const d = P(1.1);
    out.push({ t: 'line', a: pt(x - d, line + d * (horizontal ? 1 : -1)), b: pt(x + d, line - d * (horizontal ? 1 : -1)), width: LW.medium, layer: 'MATT' });
  }
  for (let i = 0; i + 1 < xs.length; i++) {
    const mid = (xs[i] + xs[i + 1]) / 2;
    const len = Math.round(xs[i + 1] - xs[i]);
    // Texten ligger på utsidan av linjen
    const textAt = line - P(0.9);
    out.push({
      t: 'text',
      p: horizontal ? { x: mid, y: textAt } : { x: textAt, y: mid },
      text: String(len),
      size: 2,
      anchor: 'middle',
      rotate: horizontal ? 0 : -90,
      layer: 'MATT',
    });
  }
  return out;
}

function stairPrims(house: House, floor: Floor, P: (n: number) => number): Prim[] {
  const out: Prim[] = [];
  const below = floorBelow(house, floor);
  for (const s of below?.stairs ?? []) {
    const g = stairGeometry(s, floorToFloor(below!));
    out.push({ t: 'poly', pts: g.outline, closed: true, fill: '#fff', stroke: '#000', width: LW.thin, dash: true, layer: 'OPPNING' });
    if (g.outline.length === 4) {
      out.push({ t: 'line', a: g.outline[0], b: g.outline[2], width: LW.hair, dash: true, layer: 'OPPNING' });
      out.push({ t: 'line', a: g.outline[1], b: g.outline[3], width: LW.hair, dash: true, layer: 'OPPNING' });
    }
    const at = add(g.bottom, mul(g.dir, Math.min(600, g.before * g.going * 0.4 + 200)));
    out.push({ t: 'text', p: { x: at.x, y: at.y + P(0.8) }, text: 'NED', size: 2.2, anchor: 'middle', bold: true, layer: 'TEXT' });
  }
  if (!floorAbove(house, floor)) return out;
  for (const s of floor.stairs ?? []) {
    const g = stairGeometry(s, floorToFloor(floor));
    out.push({ t: 'poly', pts: g.outline, closed: true, fill: '#fff', stroke: '#000', width: LW.medium, layer: 'OPPNING' });
    for (const st of g.steps) out.push({ t: 'poly', pts: st.poly, closed: true, stroke: '#000', width: LW.thin, layer: 'OPPNING' });
    out.push({ t: 'poly', pts: g.path, closed: false, stroke: '#000', width: LW.thin, layer: 'OPPNING' });
    const tperp = { x: -g.topDir.y, y: g.topDir.x };
    const head = add(g.top, mul(g.topDir, -Math.min(g.going, 300)));
    const hw = Math.min(s.width * 0.15, 150);
    out.push({ t: 'poly', pts: [g.top, add(head, mul(tperp, hw)), add(head, mul(tperp, -hw))], closed: true, fill: '#000', layer: 'OPPNING' });
    const at = add(g.bottom, mul(g.dir, Math.min(600, g.before * g.going * 0.4 + 200)));
    out.push({ t: 'text', p: { x: at.x + P(1.5), y: at.y + P(0.8) }, text: 'UPP', size: 2.2, anchor: 'start', bold: true, layer: 'TEXT' });
    out.push({
      t: 'text',
      p: add(g.top, mul(tperp, s.width / 2 + P(2.5))),
      text: `${g.rises} st ${Math.round(g.rise)}/${Math.round(g.going)}`,
      size: 1.8,
      anchor: 'middle',
      layer: 'TEXT',
    });
  }
  return out;
}

/** Möbler som tunna konturer (som i en möblerad planritning) */
export function furniturePrims(floor: Floor, plantsOnly = false): Prim[] {
  const out: Prim[] = [];
  for (const f of floor.furniture ?? []) {
    const plant = furnDef(f.type)?.plant;
    if (plantsOnly && !furnDef(f.type)?.outdoor) continue;
    if (!plant) out.push({ t: 'poly', pts: furnCorners(f), closed: true, fill: '#fff', stroke: '#555', width: LW.hair, layer: 'MOBLER' });
    for (const p of scaledParts(f)) {
      if (p.plan === false) continue;
      let pts: Point[];
      if (p.s !== 'box') {
        pts = [];
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          pts.push(toPlan(f, { x: p.x + (Math.cos(a) * p.w) / 2, y: p.y + (Math.sin(a) * p.d) / 2 }));
        }
      } else {
        pts = [
          { x: p.x - p.w / 2, y: p.y - p.d / 2 },
          { x: p.x + p.w / 2, y: p.y - p.d / 2 },
          { x: p.x + p.w / 2, y: p.y + p.d / 2 },
          { x: p.x - p.w / 2, y: p.y + p.d / 2 },
        ].map((q) => toPlan(f, q));
      }
      out.push({ t: 'poly', pts, closed: true, stroke: '#555', width: LW.hair, layer: 'MOBLER' });
    }
    for (const [a, b] of scaledLines(f)) out.push({ t: 'line', a, b, width: LW.hair, color: '#555', layer: 'MOBLER' });
  }
  return out;
}
