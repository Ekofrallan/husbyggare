// Sätter ihop ritningar på ritningsblad (A3/A4 liggande) med titelruta, skalstock och norrpil.
import { planRuleLines } from '../model/detaljplan';
import { houseAreas, type AreaSums } from '../model/areas';
import { openingList } from '../model/openinglist';
import { detectRooms } from '../model/rooms';
import { sortedFloors } from '../model/levels';
import type { House } from '../model/types';
import { buildElevation, sideLabel, SIDES } from './elevations';
import { northDeg, rotateCW } from '../model/north';
import { areaTablePrims, m2 } from './areatable';
import { roomDescriptions, roomMarks } from '../model/roomdesc';
import { roomTablePages } from './roomtable';
import { openingTablePages } from './openingtable';
import { buildPlanDrawing } from './plan';
import { bboxOf, LW, type Drawing, type Prim } from './primitives';
import { buildSection, sectionLines, sectionMarkPrims } from './section';
import { buildSitePlan } from './site';
import { plotCheck } from '../model/plot';

export type Paper = 'A3' | 'A4';
export const PAPER: Record<Paper, { w: number; h: number }> = { A3: { w: 420, h: 297 }, A4: { w: 297, h: 210 } };
const SCALES = [50, 100, 200, 500];

export interface SheetView {
  drawing: Drawing;
  scale: number;
  /** Var ritningens övre vänstra hörn hamnar på papperet (mm) */
  x: number;
  y: number;
}

export interface Sheet {
  w: number;
  h: number;
  paper: Paper;
  title: string;
  views: SheetView[];
  /** Element i pappers-mm (titelruta m.m.) */
  overlay: Prim[];
}

export interface SheetOptions {
  paper: Paper;
  /** Fast skala, eller null för automatisk */
  scale: number | null;
  date: string;
  /** Rita ut möbler på planritningarna */
  furniture: boolean;
  /** Fönster- och dörrförteckning, med beteckningarna (F1, D1 …) på planritningarna */
  openings?: boolean;
  /** Blad med areorna (BOA, BIA, BTA, OPA, BYA) */
  areas?: boolean;
  /** Rumsbeskrivning, och rumsnumren på planritningarna */
  roomDesc?: boolean;
}

const M = 10; // marginal
const fitsIn = (d: Drawing, s: number, aw: number, ah: number) =>
  (d.bbox.maxX - d.bbox.minX) / s <= aw && (d.bbox.maxY - d.bbox.minY) / s <= ah;
const TB = 26; // titelrutans höjd

export function buildSheets(house: House, opt: SheetOptions): Sheet[] {
  const floors = sortedFloors(house);
  const { w, h } = PAPER[opt.paper];
  const area = { x: M, y: M, w: w - 2 * M, h: h - 2 * M - TB - 4 };
  const roomsBy = new Map(floors.map((f) => [f.id, detectRooms(f)]));
  const areas = houseAreas(house);
  const areaLine = (name: string, a: AreaSums) => `${name}: BOA ${m2(a.boa)} · BIA ${m2(a.bia)} · BTA ${m2(a.bta)} m²`;
  const sheets: Sheet[] = [];

  // --- Situationsplan, när tomtgränsen är ritad ---
  const info = plotCheck(house);
  if (info) {
    const SITE = [200, 400, 500, 1000, 2000];
    let siteScale = opt.scale && opt.scale >= 200 ? opt.scale : SITE[SITE.length - 1];
    let site = buildSitePlan(house, siteScale)!;
    if (!opt.scale || opt.scale < 200)
      for (const s of SITE) {
        const d = buildSitePlan(house, s)!;
        if (fitsIn(d, s, area.w - 30, area.h - 22)) {
          siteScale = s;
          site = d;
          break;
        }
      }
    const sw = (site.bbox.maxX - site.bbox.minX) / siteScale;
    const sh = (site.bbox.maxY - site.bbox.minY) / siteScale;
    const a1 = (info.area / 1e6).toFixed(0), b1 = (info.bya / 1e6).toFixed(0);
    const extra = [
      `${house.plot?.name ? 'Fastighet ' + house.plot.name + ' · ' : ''}Tomtarea ${a1} m² · Byggnadsarea ${b1} m² (${info.pct.toFixed(0)} %)`,
      info.maxBya != null ? `Byggrätt enligt detaljplan ${(info.maxBya / 1e6).toFixed(0)} m² byggnadsarea` : 'Byggrätt: kontrollera detaljplanen',
    ];
    const lx = area.x + 2;
    const legend = (y: number, text: string, bold = false): Extract<Prim, { t: 'text' }> => ({ t: 'text', p: { x: lx, y }, text, size: 2.4, bold, layer: 'TEXT' });
    sheets.push({
      w,
      h,
      paper: opt.paper,
      title: 'Situationsplan',
      views: [{ drawing: site, scale: siteScale, x: area.x + (area.w - sw) / 2, y: area.y + 12 + (area.h - 22 - sh) / 2 }],
      overlay: [
        ...titleBlock(w, h, house.name, 'Situationsplan', siteScale, opt, extra),
        ...northArrow(area.x + area.w - 12, area.y + 14, house),
        ...scaleBar(area.x + 2, area.y + area.h - 4, siteScale),
        { t: 'line', a: { x: lx, y: area.y + 3 }, b: { x: lx + 12, y: area.y + 3 }, width: LW.wall, dash: true, layer: 'TEXT' },
        legend(area.y + 4, '               Tomtgräns'),
        legend(area.y + 8.5, `Avstånd från fasadliv till tomtgräns i meter${info.sides.some((s) => s.tooClose) ? ' (rött = närmare än ' + (info.minDist / 1000).toFixed(1).replace('.', ',') + ' m)' : ''}`),
        { ...legend(area.y + 13, 'Underlag: egen skiss. Till bygglovet ska situationsplanen ritas på kommunens nybyggnadskarta.'), color: '#b03a2e' },
        ...planRuleLines(house).map((t, i) => legend(area.y + 17.5 + i * 4.5, t)),
      ],
    });
  }

  // --- Planritningar, ett blad per våning (samma skala på alla) ---
  const fits = (d: Drawing, s: number, aw: number, ah: number) =>
    (d.bbox.maxX - d.bbox.minX) / s <= aw && (d.bbox.maxY - d.bbox.minY) / s <= ah;
  const list = opt.openings ? openingList(house) : null;
  const descs = opt.roomDesc ? roomDescriptions(house) : [];
  const nosOf = (floorId: string) => new Map(descs.filter((r) => r.floorId === floorId).map((r) => [r.key, r.no]));
  const drawFloors = floors.filter((f) => f.walls.length > 0);
  const cuts = sectionLines(house);
  // Planritningar med snittlinjerna för sektionerna utritade
  const plansAt = (s: number) =>
    drawFloors.map((f) => {
      const d = buildPlanDrawing(f, roomsBy.get(f.id)!, s, house, { furniture: opt.furniture, marks: list?.marks, roomNos: nosOf(f.id) });
      const prims = [...d.prims, ...cuts.flatMap((c) => sectionMarkPrims(house, c, s))];
      return { prims, bbox: bboxOf(prims, s) };
    });
  let planScale = opt.scale ?? SCALES[SCALES.length - 1];
  let plans = plansAt(planScale);
  if (!opt.scale) {
    for (const s of SCALES) {
      const ds = plansAt(s);
      if (ds.every((d) => fits(d, s, area.w - 30, area.h - 10))) {
        planScale = s;
        plans = ds;
        break;
      }
    }
  }
  drawFloors.forEach((floor, i) => {
    const plan = plans[i];
    const pw = (plan.bbox.maxX - plan.bbox.minX) / planScale;
    const ph = (plan.bbox.maxY - plan.bbox.minY) / planScale;
    const extra = [areaLine(floor.name, areas.floors.find((x) => x.id === floor.id)!)];
    if (floors.length > 1) extra.push(areaLine('Hela huset', areas.total));
    sheets.push({
      w,
      h,
      paper: opt.paper,
      title: floor.name,
      views: [{ drawing: plan, scale: planScale, x: area.x + (area.w - pw) / 2, y: area.y + (area.h - ph) / 2 }],
      overlay: [
        ...titleBlock(w, h, house.name, `Planritning – ${floor.name}`, planScale, opt, extra),
        ...northArrow(area.x + area.w - 12, area.y + 14, house),
        ...scaleBar(area.x + 2, area.y + area.h - 4, planScale),
      ],
    });
  });

  // --- Blad 2: fasader (2 × 2) ---
  const cellW = area.w / 2;
  const cellH = area.h / 2;
  let elScale = opt.scale ?? SCALES[SCALES.length - 1];
  let elevs = SIDES.map((s) => buildElevation(house, s.id, elScale));
  if (!opt.scale) {
    for (const s of SCALES) {
      const ds = SIDES.map((sd) => buildElevation(house, sd.id, s));
      if (ds.every((d) => fits(d, s, cellW - 8, cellH - 12))) {
        elScale = s;
        elevs = ds;
        break;
      }
    }
  }
  const views: SheetView[] = [];
  const elOverlay: Prim[] = [...titleBlock(w, h, house.name, 'Fasader', elScale, opt, house.north === undefined ? ['Planens uppåt antas vara norr'] : [])];
  elevs.forEach((d, i) => {
    const cx = area.x + (i % 2) * cellW;
    const cy = area.y + Math.floor(i / 2) * cellH;
    const dw = (d.bbox.maxX - d.bbox.minX) / elScale;
    const dh = (d.bbox.maxY - d.bbox.minY) / elScale;
    views.push({ drawing: d, scale: elScale, x: cx + (cellW - dw) / 2, y: cy + (cellH - 8 - dh) / 2 });
    elOverlay.push({ t: 'text', p: { x: cx + cellW / 2, y: cy + cellH - 3 }, text: sideLabel(house, SIDES[i].id), size: 3.5, bold: true, anchor: 'middle', layer: 'TEXT' });
  });
  sheets.push({ w, h, paper: opt.paper, title: 'Fasader', views, overlay: elOverlay });

  // --- Sektioner A–A och B–B bredvid varandra ---
  if (cuts.length) {
    const secW = area.w / 2;
    let secScale = opt.scale ?? SCALES[SCALES.length - 1];
    let secs = cuts.map((c) => buildSection(house, c, secScale));
    if (!opt.scale) {
      for (const s of SCALES) {
        const ds = cuts.map((c) => buildSection(house, c, s));
        if (ds.every((d) => fits(d, s, secW - 8, area.h - 14))) {
          secScale = s;
          secs = ds;
          break;
        }
      }
    }
    const secViews: SheetView[] = [];
    const secOverlay: Prim[] = [...titleBlock(w, h, house.name, 'Sektioner', secScale, opt, ['Snittlinjerna syns på planritningarna'])];
    secs.forEach((d, i) => {
      const cx = area.x + i * secW;
      const dw = (d.bbox.maxX - d.bbox.minX) / secScale;
      const dh = (d.bbox.maxY - d.bbox.minY) / secScale;
      secViews.push({ drawing: d, scale: secScale, x: cx + (secW - dw) / 2, y: area.y + (area.h - 10 - dh) / 2 });
      secOverlay.push({ t: 'text', p: { x: cx + secW / 2, y: area.y + area.h - 3 }, text: `Sektion ${cuts[i].id}–${cuts[i].id}`, size: 3.5, bold: true, anchor: 'middle', layer: 'TEXT' });
    });
    sheets.push({ w, h, paper: opt.paper, title: 'Sektioner', views: secViews, overlay: secOverlay });
  }

  // --- Areor ---
  if (opt.areas && areas.floors.length)
    sheets.push({
      w,
      h,
      paper: opt.paper,
      title: 'Areor',
      views: [],
      overlay: [...titleBlock(w, h, house.name, 'Areor', null, opt, []), ...areaTablePrims(areas, area)],
    });

  // --- Rumsbeskrivning ---
  if (descs.length) {
    const marks = new Map(list ? floors.map((f) => [f.id, roomMarks(f, list.marks)]) : []);
    const pages = roomTablePages(descs.map((r) => ({ ...r, marks: marks.get(r.floorId)?.get(r.key) ?? [] })), area);
    pages.forEach((prims, i) =>
      sheets.push({
        w,
        h,
        paper: opt.paper,
        title: pages.length > 1 ? `Rumsbeskrivning ${i + 1}` : 'Rumsbeskrivning',
        views: [],
        overlay: [...titleBlock(w, h, house.name, 'Rumsbeskrivning', null, opt, pages.length > 1 ? [`Blad ${i + 1} av ${pages.length}`] : []), ...prims],
      }),
    );
  }

  // --- Fönster- och dörrförteckning ---
  if (list?.rows.length) {
    const pages = openingTablePages(list.rows, area);
    pages.forEach((prims, i) => {
      const extra = ['Beteckningarna syns på planritningarna'];
      if (pages.length > 1) extra.push(`Blad ${i + 1} av ${pages.length}`);
      sheets.push({
        w,
        h,
        paper: opt.paper,
        title: pages.length > 1 ? `Fönster och dörrar ${i + 1}` : 'Fönster och dörrar',
        views: [],
        overlay: [...titleBlock(w, h, house.name, 'Fönster- och dörrförteckning', null, opt, extra), ...prims],
      });
    });
  }

  return sheets;
}

function titleBlock(w: number, h: number, houseName: string, title: string, scale: number | null, opt: SheetOptions, extra: string[]): Prim[] {
  const x0 = M;
  const x1 = w - M;
  const y0 = h - M - TB;
  const y1 = h - M;
  const out: Prim[] = [];
  const rect = (a: number, b: number, c: number, d: number, width: number): Prim => ({
    t: 'poly',
    pts: [
      { x: a, y: b },
      { x: c, y: b },
      { x: c, y: d },
      { x: a, y: d },
    ],
    closed: true,
    stroke: '#000',
    width,
    layer: 'TEXT',
  });
  // Ram runt hela bladet
  out.push(rect(M, M, w - M, h - M, LW.medium));
  out.push(rect(x0, y0, x1, y1, LW.medium));
  const c1 = x0 + (x1 - x0) * 0.3;
  const c2 = x0 + (x1 - x0) * 0.55;
  const c3 = x0 + (x1 - x0) * 0.72;
  for (const c of [c1, c2, c3]) out.push({ t: 'line', a: { x: c, y: y0 }, b: { x: c, y: y1 }, width: LW.thin, layer: 'TEXT' });
  const txt = (x: number, y: number, text: string, size: number, bold = false): Extract<Prim, { t: 'text' }> => ({ t: 'text', p: { x, y }, text, size, bold, layer: 'TEXT' });
  const small = (x: number, y: number, text: string) => ({ ...txt(x, y, text, 2), color: '#555' });

  out.push(small(x0 + 3, y0 + 5, 'PROJEKT'));
  out.push(txt(x0 + 3, y0 + 14, houseName, 6, true));
  extra.forEach((e, i) => out.push(txt(x0 + 3, y0 + 20 + i * 4, e, 2.5)));

  out.push(small(c1 + 3, y0 + 5, 'RITNING'));
  out.push(txt(c1 + 3, y0 + 13, title, 4.5, true));
  out.push(txt(c1 + 3, y0 + 21, scale === null ? `Tabell (${opt.paper})` : `Skala 1:${scale} (${opt.paper})`, 3));

  out.push(small(c2 + 3, y0 + 5, 'DATUM'));
  out.push(txt(c2 + 3, y0 + 12, opt.date, 3.2));
  out.push(txt(c2 + 3, y0 + 20, 'Mått i millimeter', 2.5));

  out.push({ ...txt(c3 + 3, y0 + 8, 'SKISS – EJ BYGGHANDLING', 3.5, true), color: '#b03a2e' });
  out.push(txt(c3 + 3, y0 + 14, 'Egen skiss framtagen i Husbyggare.', 2.3));
  out.push(txt(c3 + 3, y0 + 18.5, 'Ska granskas och bearbetas av arkitekt', 2.3));
  out.push(txt(c3 + 3, y0 + 23, 'och konstruktör innan bygglov/byggstart.', 2.3));
  return out;
}

function northArrow(x: number, y: number, house: House): Prim[] {
  const deg = northDeg(house);
  const P = (dx: number, dy: number) => {
    const r = rotateCW({ x: dx, y: dy }, deg);
    return { x: x + r.x, y: y + r.y };
  };
  const out: Prim[] = [
    { t: 'poly', pts: [P(0, -8), P(3.5, 4), P(0, 1.5), P(-3.5, 4)], closed: true, fill: '#000', layer: 'TEXT' },
    { t: 'text', p: { x: P(0, -11).x, y: P(0, -11).y + 1.4 }, text: 'N', size: 4, bold: true, anchor: 'middle', layer: 'TEXT' },
  ];
  if (house.north === undefined) out.push({ t: 'text', p: { x, y: y + 9.5 }, text: '(antaget)', size: 2, anchor: 'middle', color: '#555', layer: 'TEXT' });
  return out;
}

function scaleBar(x: number, y: number, scale: number): Prim[] {
  const stepM = scale <= 100 ? 1 : scale <= 200 ? 2 : 5;
  const seg = (stepM * 1000) / scale; // mm på papper
  const out: Prim[] = [];
  for (let i = 0; i < 5; i++) {
    out.push({
      t: 'poly',
      pts: [
        { x: x + i * seg, y: y - 1.5 },
        { x: x + (i + 1) * seg, y: y - 1.5 },
        { x: x + (i + 1) * seg, y },
        { x: x + i * seg, y },
      ],
      closed: true,
      fill: i % 2 ? '#fff' : '#000',
      stroke: '#000',
      width: LW.hair,
      layer: 'TEXT',
    });
    out.push({ t: 'text', p: { x: x + i * seg, y: y - 2.5 }, text: String(i * stepM), size: 2, anchor: 'middle', layer: 'TEXT' });
  }
  out.push({ t: 'text', p: { x: x + 5 * seg, y: y - 2.5 }, text: `${5 * stepM} m`, size: 2, anchor: 'middle', layer: 'TEXT' });
  return out;
}
