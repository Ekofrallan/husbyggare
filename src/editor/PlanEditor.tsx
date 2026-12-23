import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { PARDORR, roomTypeInfo, WALL_PRESETS } from '../model/defaults';
import { add, cross, dist, dot, leftNormal, mul, normalize, samePoint, sub } from '../model/geometry';
import {
  addOpening,
  addOpeningCopy,
  addRectangle,
  addStair,
  deleteStair,
  updateStair,
  addWalls,
  collinearChain,
  deleteOpening,
  deleteRoomTag,
  deleteWall,
  breakWall,
  isBreak,
  moveNodes,
  normalizeFloor,
  pushWalls,
  removeBreak,
  updateOpening,
  wallDir,
  wallLength,
} from '../model/ops';
import { floorAbove, floorBelow, floorToFloor, sortedFloors, stairGeometry } from '../model/levels';
import { isAutoOpening, isStairPass, withStairOpenings } from '../model/stairpass';
import { windowVoids } from '../model/tallwindow';
import { chimneyOutline, chimneysThrough } from '../model/chimney';
import { addPaving, deletePaving, hitPaving, isHard, ISLAND_COLOR, EDGE_COLOR, PAVING_DEFAULT, PAVING_KINDS, pavingMat, pavingNew, pavingShape, pavingSorted, pavingSvgPath, updatePaving } from '../model/paving';
import { buildingFootprint, detectRooms, roomAt, type Room } from '../model/rooms';
import { equipmentOf } from '../construction';
import { equipCorners, equipInfo, toPlace, clearCorners, equipCheck, type Equip } from '../construction/equipment';
import { projectOnSegment } from '../model/geometry';
import { pointInPolygon } from '../model/geometry';
import { roofModel } from '../model/roof';
import { deleteSolar, solarGroups, togglePanel, updateSolar, type SolarGroup } from '../model/solar';
import { addBalcony, BALC, balconies, balconySpot, deleteBalcony, tryBalcony, updateBalcony, type Balc } from '../model/balcony';
import { addRoofWindow, deleteRoofWindow, roofWindows, tryRoofWindow, updateRoofWindow, type RoofWin } from '../model/roofwindow';
import { FloorBar } from './FloorBar';
import { PlotDraft, PlotLayer } from './PlotLayer';
import { plotCheck, plotPoly } from '../model/plot';
import { prickPolys } from '../model/detaljplan';
import { StairSymbol } from './StairSymbol';
import { shiftedWall } from '../model/wallshift';
import { northDeg } from '../model/north';
import { balconyPolys, dimPush, outerDimSides } from '../drawing/plan';
import { addFoundation, deleteFoundation, foundationInfo, foundationPoly, hitFoundation, plintPoints, updateFoundation } from '../model/foundations';

/** Luftrum: inget golv – vit yta med streckat kryss, som ett hål i bjälklaget */
function VoidSymbol({ poly, px }: { poly: { x: number; y: number }[]; px: (n: number) => number }) {
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const id = `void-${Math.round(x0)}-${Math.round(y0)}`;
  const dash = `${px(7)} ${px(5)}`;
  return (
    <g>
      <clipPath id={id}>
        <polygon points={poly.map((p) => `${p.x},${p.y}`).join(' ')} />
      </clipPath>
      <polygon points={poly.map((p) => `${p.x},${p.y}`).join(' ')} fill="#ffffff" />
      <g clipPath={`url(#${id})`} stroke="#7d8794" strokeWidth={px(1)} strokeDasharray={dash}>
        <line x1={x0} y1={y0} x2={x1} y2={y1} />
        <line x1={x0} y1={y1} x2={x1} y2={y0} />
      </g>
    </g>
  );
}
import { saveHouse } from '../io/server';
import { FurnitureSymbol } from './FurnitureSymbol';
import { startOn } from '../model/walkstart';
import { furnCorners, furnDef, furnTop, snapToFurniture, snapToWall, toPlan, wcTurnArea } from '../model/furniture';
import { getMaterial, materialUrl } from '../model/materials';
import { addFurniture, deleteFurniture, updateFurniture } from '../model/ops';
import { wallPolygons } from '../model/wallgeom';
import type { Floor, Furniture, Opening, Point, Wall } from '../model/types';
import { CONCRETE_WALL, isConcrete } from '../model/types';
import { activeFloor, useStore } from '../store';
import { electricPoints, type ElPoint } from '../construction/electrical';
import { addElDevice, moveElPoint, removeElPoint, snapElPoint } from '../model/elops';
import { hitNode, hitOpening, hitWall, openingPlacement, snapOpeningOffset } from './hit';
import { addZone, deleteZone, hitZone, updateZone, zoneEndOnWall } from '../model/zones';
import { snap, type SnapResult } from './snap';
import { PlanCheckLayer } from './PlanCheckLayer';
import { usePlanIssues } from '../ui/usePlanIssues';
import { formatArea, formatM } from './format';
import { addItems, allItems, itemKey, itemsBox, itemsInBox, roomItems, toggleItems, transformItems, wholeRooms, type MultiItem } from '../model/multisel';
import { patchUnderlay, underlayH } from '../model/underlay';
import type { Underlay } from '../model/types';
import { deleteNote as deleteNoteOp, hitNote, noteShort, updateNote } from '../model/notes';
import { arrowHead, arrowStart, deleteText, hitText, textBox, textH, textLines, updateText } from '../model/planText';
import type { PlanText } from '../model/types';
import type { Note } from '../model/types';
import { addMeasure, deleteMeasure, hitMeasure, measureLabel, measureLength, measureSnap, measureTargets, updateMeasure, type MeasureSnap } from '../model/measure';
import { copySel, deleteSel, moveSel, pasteSel, rotateSel, selToItems, setItems } from './multiActions';

type Drag =
  | { kind: 'pan'; sx: number; sy: number; ox: number; oy: number }
  | { kind: 'node'; from: Point; moved: boolean }
  | { kind: 'wall'; start: Point; normal: Point; nodes: Point[]; chainIds: string[]; breakNodes: Point[]; moved: boolean }
  | { kind: 'el'; key: string; start: Point; moved: boolean }
  | { kind: 'opening'; id: string; moved: boolean }
  | { kind: 'stair'; id: string; start: Point; center: Point; moved: boolean }
  | { kind: 'foundation'; id: string; start: Point; a: Point; b: Point; moved: boolean }
  | { kind: 'paving'; id: string; start: Point; pts: Point[]; moved: boolean }
  | { kind: 'equip'; e: Equip; start: Point; moved: boolean }
  | { kind: 'pavePt'; id: string; index: number; moved: boolean }
  | { kind: 'plotPt'; index: number; moved: boolean }
  | { kind: 'plot'; start: Point; pts: Point[]; moved: boolean }
  | { kind: 'furniture'; id: string; start: Point; center: Point; rotation: number; moved: boolean }
  | { kind: 'furnRotate'; id: string; center: Point; moved: boolean }
  | { kind: 'zoneEnd'; id: string; end: 'a' | 'b'; moved: boolean }
  /** Shift + klick eller ruta: lägg till i (eller ta bort ur) markeringen */
  | { kind: 'box'; start: Point; hit: MultiItem[]; boxing: boolean }
  /** Dra flera markerade saker */
  | { kind: 'multi'; start: Point; items: MultiItem[]; d: Point; moved: boolean }
  /** Dra i en ände på ett mått */
  | { kind: 'measureEnd'; id: string; end: 'a' | 'b'; moved: boolean }
  /** Dra en anteckning (lapp) */
  | { kind: 'note'; id: string; start: Point; at0: Point; moved: boolean }
  /** Dra en text (pilens spets ligger kvar), dra i pilspetsen, eller dra ut en ny text med pil */
  | { kind: 'text'; id: string; start: Point; at0: Point; moved: boolean }
  | { kind: 'textTip'; id: string; moved: boolean }
  | { kind: 'textNew'; start: Point }
  | { kind: 'roofwin'; id: string; start: Point; at0: Point; moved: boolean }
  /** Flytta en balkong längs huset, eller dra i en kant */
  | { kind: 'balcony'; id: string; grab: BalcGrab; start: Point; c0: Point; edge: number; moved: boolean }
  /** Flytta en grupp solpaneler (utan att dra: panelen man klickade på) */
  | { kind: 'solar'; id: string; start: Point; at0: Point; panel: string; was: boolean; moved: boolean }
  /** Flytta underlägget (bilden under ritningen) */
  | { kind: 'underlay'; start: Point; c0: Point; moved: boolean };

/** Vridhandtagets läge: en bit bakom möbeln (lokal −y), avstånd i mm */
function furnHandle(f: { center: Point; rotation: number; d: number }, gap: number): Point {
  return toPlan(f, { x: 0, y: -f.d / 2 - gap });
}

type BalcGrab = 'move' | 'depth' | 'left' | 'right';

/** Handtagen på en balkongs tre fria kanter */
const balcHandles = (x: Balc): { grab: BalcGrab; p: Point }[] => {
  const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const [p0, p1, p2, p3] = x.poly;
  return [
    { grab: 'depth', p: mid(p2, p3) },
    { grab: 'left', p: mid(p0, p3) },
    { grab: 'right', p: mid(p1, p2) },
  ];
};

/** Balkong i ritningen: golv med brädor, räcke och area. over = sedd från våningen under (streckad, med stolparna) */
function BalconySymbol({ x, px, selected, draft, over }: { x: Balc; px: (n: number) => number; selected?: boolean; draft?: boolean; over?: boolean }) {
  const col = x.problem ? '#c0392b' : selected || draft ? '#2f6fde' : '#7a5c3a';
  const pts = x.poly.map((p) => `${p.x},${p.y}`).join(' ');
  const line = (k: string, a: Point, b: Point, w: number, c = col) => <line key={k} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={c} strokeWidth={w} />;
  const posts = x.posts.map(({ p }, i) => <rect key={`p${i}`} x={p.x - BALC.post / 2} y={p.y - BALC.post / 2} width={BALC.post} height={BALC.post} fill={over ? '#59616c' : 'none'} stroke="#59616c" strokeWidth={px(0.8)} strokeDasharray={over ? undefined : `${px(2)} ${px(2)}`} />);
  if (over)
    return (
      <g pointerEvents="none" className="balcony-over">
        <polygon points={pts} fill="none" stroke="#8a7a66" strokeWidth={px(1)} strokeDasharray={`${px(6)} ${px(4)}`} />
        {posts}
      </g>
    );
  const boards: React.ReactNode[] = [];
  const [p0, p1, p2, p3] = x.poly;
  for (let d = 145; d < x.b.depth; d += 145) {
    const at = (a: Point, b: Point) => ({ x: a.x + ((b.x - a.x) * d) / x.b.depth, y: a.y + ((b.y - a.y) * d) / x.b.depth });
    boards.push(line(`b${d}`, at(p0, p3), at(p1, p2), px(0.5), '#c9ab84'));
  }
  const c = { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 };
  return (
    <g pointerEvents="none" opacity={draft ? 0.7 : 1} className="balcony">
      <polygon points={pts} fill={x.problem ? '#f3c4bd' : '#ead7bb'} stroke={col} strokeWidth={px(selected ? 2 : 1)} />
      {boards}
      {posts}
      {x.rails.map((r, i) => line(`r${i}`, r.a, r.b, Math.max(50, px(2)), col))}
      <text x={c.x} y={c.y} fontSize={px(12)} textAnchor="middle" dominantBaseline="middle" fill="#4a3a26" stroke="#ead7bb" strokeWidth={px(3)} paintOrder="stroke">
        {x.b.width / px(1) > 115 ? 'Balkong ' : ''}
        {x.area.toFixed(1).replace('.', ',')} m²
      </text>
      {selected && balcHandles(x).map((h) => <circle key={h.grab} cx={h.p.x} cy={h.p.y} r={px(6)} fill="#fff" stroke="#2f6fde" strokeWidth={px(2)} />)}
    </g>
  );
}

/** Takfönster i ritningen: streckad kontur med kryss */
function RoofWinSymbol({ w, px, selected, draft }: { w: RoofWin; px: (n: number) => number; selected?: boolean; draft?: boolean }) {
  const col = w.problem ? '#c0392b' : selected || draft ? '#2f6fde' : '#3f5a70';
  const d = w.hole;
  return (
    <g pointerEvents="none" opacity={draft ? 0.7 : 1} className="roof-window">
      <polygon points={d.map((p) => `${p.x},${p.y}`).join(' ')} fill={w.problem ? '#c0392b' : '#8fb9d8'} fillOpacity={selected ? 0.35 : 0.18} stroke={col} strokeWidth={px(selected ? 2 : 1.3)} strokeDasharray={`${px(6)} ${px(3)}`} />
      {[[0, 2], [1, 3]].map(([i, j]) => (
        <line key={i} x1={d[i].x} y1={d[i].y} x2={d[j].x} y2={d[j].y} stroke={col} strokeWidth={px(0.7)} strokeDasharray={`${px(6)} ${px(3)}`} />
      ))}
    </g>
  );
}

/** En grupp solpaneler sedd uppifrån. Rutor som inte får plats visas bara när gruppen är markerad. */
function SolarSymbol({ g, px, selected }: { g: SolarGroup; px: (n: number) => number; selected: boolean }) {
  return (
    <g pointerEvents="none" className="solar-group">
      {g.panels.map((p) => {
        const on = !p.blocked && !p.off;
        if (!on && !selected) return null;
        return (
          <polygon
            key={p.key}
            points={p.corners.map((q) => `${q.x},${q.y}`).join(' ')}
            fill={on ? '#1d2a44' : 'none'}
            fillOpacity={0.82}
            stroke={on ? (selected ? '#2f6fde' : '#8ea3c4') : p.blocked ? '#c0392b' : '#2f6fde'}
            strokeOpacity={on ? 1 : 0.55}
            strokeWidth={px(on && selected ? 2 : 1)}
            strokeDasharray={on ? undefined : `${px(4)} ${px(3)}`}
          />
        );
      })}
    </g>
  );
}

const BG = '#f6f3ec';

const HINTS: Record<string, string> = {
  solceller: 'Fyll ett takfall från panelen till höger. Dra i gruppen för att flytta den. Klicka på en panel i den markerade gruppen för att ta bort den eller lägga tillbaka den.',
  balkong: 'Klicka vid den yttervägg där balkongen ska sitta. Mitten fäster mot dörrar och fönster (Alt = fritt). Dra för att flytta, dra i handtagen för att ändra måtten.',
  balkongUpper: 'Balkonger sitter på övervåningen – byt våning med PgUp, eller lägg till en våning på fliken Våning.',
  takfonster: 'Klicka i ritningen där takfönstret ska sitta. Dra för att flytta det. Röd ram = det går inte att bygga där, panelen säger varför.',
  select: 'Klicka för att markera. Dra i hörn eller väggar för att flytta dem – de fastnar mot våningen under (Alt = fritt). Dubbelklicka på en vägg för att bryta den. Delete tar bort. Shift-klicka eller dra en ruta med Shift för att markera flera, Ctrl+A markerar allt.',
  multi: 'Dra för att flytta det markerade · piltangenter flyttar 1 cm (Shift 10 cm) · Q/E vrider 90° · Ctrl+C kopierar, Ctrl+V klistrar in (även på en annan våning) · Delete tar bort · Shift-klicka för att lägga till eller ta bort.',
  wallStart: 'Klicka där väggen ska börja.',
  wallNext: 'Klicka för nästa hörn · skriv längd i meter + Enter · Esc, högerklick eller dubbelklick avslutar.',
  rect: 'Klicka i ett hörn och sedan i motsatt hörn – fyra väggar skapas.',
  rectNext: 'Klicka i motsatt hörn. Esc avbryter.',
  door: 'Klicka på en vägg för att sätta en dörr. Peka på den sida dörren ska öppnas mot. Välj sort i raden under verktygen.',
  window: 'Klicka på en vägg för att sätta ett fönster.',
  paste: 'Klicka på en vägg för att klistra in kopian – klicka igen för fler. Peka på den sida en dörr ska öppnas mot. Esc avslutar.',
  furniture: 'Klicka för att ställa ut möbeln. Den fäster mot närmaste vägg (håll Alt för att ställa fritt). Q/E vrider 90°, Shift+Q/E 15°.',
  furniturePick: 'Välj en möbel i katalogen till höger.',
  el: 'Dra i en elpunkt för att flytta den (väggapparater fäster mot väggen). Delete tar bort. Välj Vägguttag, Strömbrytare eller Taklampa i panelen för att lägga till.',
  elPlace: 'Klicka för att sätta ut. Uttag och strömbrytare fäster mot närmaste vägg på den sida du pekar. Esc avbryter.',
  grund: 'Klicka i ett hörn och sedan i motsatt hörn för att lägga ut en grund. Klicka på en grund för att markera och dra den. Välj sort i raden under verktygen.',
  grundNext: 'Klicka i motsatt hörn. Esc avbryter.',
  grundUpper: 'Grund läggs på nedersta våningen – byt våning med PgDn.',
  uppfart: 'Välj sort och material i raden under verktygen. Markera en uppfart med Markera-verktyget för att dra den, forma om den i handtagen eller ändra den i panelen.',
  uppfartUpper: 'Uppfart och trädgård ritas på våningen i marknivå – byt våning med PgUp/PgDn.',
  zon: 'Klicka på en vägg där zongränsen ska börja och sedan på väggen mitt emot. Gränsen delar rummet i två zoner som får egen typ, area och golv – men det blir ingen vägg.',
  zonNext: 'Klicka på väggen (eller en annan zongräns) där gränsen ska sluta. Esc avbryter.',
  tomt: 'Klicka i tomtgränsens hörn ett i taget. Klicka på första hörnet, dubbelklicka eller tryck Enter för att stänga gränsen. Måtten finns på kommunens karta.',
  tomtEdit: 'Dra i ett hörn för att flytta det, eller i en gränslinje för att flytta hela tomten. Dubbelklicka på en linje för ett nytt hörn och på ett hörn för att ta bort det. Vrid tomten i panelen under Hus.',
  matt: 'Klicka där mätningen ska börja. Punkten fäster mot väggarnas ytor och hörn, dörrarnas och fönstrens kanter och möblernas kanter (Alt = fritt). Dra i en ände på ett mått för att flytta den.',
  underlayMove: 'Dra i bilden för att flytta den så att den hamnar rätt. Esc eller Klar i panelen avslutar.',
  underlayA: 'Klicka i ena änden av ett mått du känner på bilden, t.ex. ett hörn på en vägg vars längd står utskriven. Zooma in för att träffa rätt.',
  underlayB: 'Klicka i andra änden av måttet (Shift = vågrätt eller lodrätt). Skriv sedan längden i panelen.',
  underlayLen: 'Skriv hur långt det är mellan punkterna i verkligheten i panelen till höger. Klicka på bilden igen för att börja om.',
  lapp: 'Klicka där lappen ska sitta och skriv texten i panelen till höger. Klicka på en lapp för att läsa, svara eller bocka av – dra i den för att flytta den.',
  text: 'Klicka där texten ska stå och skriv i panelen till höger. För en pil: dra från det pilen ska peka på till där texten ska stå. Dra i en text eller pilspets för att flytta den.',
  mattNext: 'Klicka där mätningen ska sluta – den fäster gärna vinkelrätt mot en yta. Shift = vågrätt eller lodrätt. Esc avbryter.',
  stair: 'Klicka där trappan ska stå. Den går upp till våningen ovanför – vrid och ändra mått i panelen.',
};

export function PlanEditor() {
  const svgRef = useRef<SVGSVGElement>(null);
  const house = useStore((s) => s.house);
  // Måttkedjor utanför huset (av/på, sparas i webbläsaren)
  const [showDims, setShowDims] = useState(() => localStorage.getItem('husbyggare.dims.v1') !== '0');
  const toggleDims = () =>
    setShowDims((v) => {
      localStorage.setItem('husbyggare.dims.v1', v ? '0' : '1');
      return !v;
    });
  const floor = useStore(activeFloor);
  const planMarks = useStore((s) => s.planMarks);
  const planIssues = usePlanIssues(planMarks);
  const tool = useStore((s) => s.tool);
  const selection = useStore((s) => s.selection);
  const wallKind = useStore((s) => s.wallKind);
  const wallConcrete = useStore((s) => s.wallConcrete);
  /** Nyritade väggar blir betongväggar om man valt Betongvägg */
  const asDrawn = (before: Floor, after: Floor): Floor => {
    if (!wallConcrete || wallKind !== 'innervagg') return after;
    const old = new Set(before.walls.map((w) => w.id));
    return {
      ...after,
      walls: after.walls.map((w) => (!old.has(w.id) && w.kind === 'innervagg' ? { ...w, concrete: true, thickness: CONCRETE_WALL, bearing: true } : w)),
    };
  };
  const view = useStore((s) => s.view);
  const viewport = useStore((s) => s.viewport);
  const st = useStore.getState;

  const rooms = useMemo(() => detectRooms(floor), [floor]);
  // Teknik (fördelarskåp, elcentral, aggregat …) – räknas fram ur huset, lite efter ändringarna så att ritandet går snabbt
  const houseLater = useDeferredValue(house);
  const equipAll = useMemo(() => equipmentOf(houseLater), [houseLater]);
  const [equipDrag, setEquipDrag] = useState<{ key: string; c: Point; front: Point } | null>(null);
  const equip = equipAll
    .filter((e) => e.floorId === floor.id)
    .map((e) => (equipDrag?.key === e.key ? { ...e, c: equipDrag.c, front: equipDrag.front, along: { x: equipDrag.front.y, y: -equipDrag.front.x } } : e));
  /** Var en teknikdel hamnar när den dras: mot närmaste vägg i rummet (eller fasaden för mätarskåp och utedel) */
  const snapEquip = (e: Equip, t: Point, free: boolean): { c: Point; front: Point } => {
    const meta = equipInfo(e.key);
    const rnd = (p: Point) => ({ x: Math.round(p.x / 10) * 10, y: Math.round(p.y / 10) * 10 });
    if (free) return { c: rnd(t), front: e.front };
    let best: { p: Point; n: Point; d: number } | null = null;
    const consider = (poly: Point[], max: number, outward: boolean) =>
      poly.forEach((a, i) => {
        const b = poly[(i + 1) % poly.length];
        const pr = projectOnSegment(t, a, b);
        if (pr.dist > max || (best && pr.dist >= best.d)) return;
        let n = leftNormal(normalize(sub(b, a)));
        const inside = pointInPolygon(add(pr.point, mul(n, 100)), poly);
        if (inside === outward) n = mul(n, -1);
        best = { p: pr.point, n, d: pr.dist };
      });
    if (meta.outdoor || meta.facade) {
      for (const poly of buildingFootprint(floor).outer) consider(poly, meta.facade ? 1500 : 2500, true);
      const b = best as { p: Point; n: Point; d: number } | null;
      if (b) {
        const gap = meta.facade ? e.d / 2 : Math.max(e.d / 2 + 150, dot(sub(t, b.p), b.n));
        return { c: rnd(add(b.p, mul(b.n, gap))), front: b.n };
      }
      return { c: rnd(t), front: e.front };
    }
    const room = roomAt(rooms, t);
    if (room) consider(room.inner, 700, false);
    const b = best as { p: Point; n: Point; d: number } | null;
    if (b) return { c: rnd(add(b.p, mul(b.n, e.d / 2 + 20))), front: b.n };
    return { c: rnd(t), front: e.front };
  };
  // Innerväggar ritas först så att ytterväggarna hamnar ovanpå i anslutningarna
  const wallsSorted = useMemo(
    () => floor.walls.slice().sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'innervagg' ? -1 : 1)),
    [floor],
  );
  const wallPolys = useMemo(() => wallPolygons(floor), [floor]);
  // Våningen under (eller ovanför, om vi är i källaren) visas svagt som stöd
  const ghost = floor.level < 0 ? floorAbove(house, floor) : floorBelow(house, floor);
  const ghostPolys = useMemo(() => (ghost ? [...wallPolygons(ghost).values()] : []), [ghost]);
  const below = floorBelow(house, floor);
  const stairsBelow = below?.stairs ?? [];
  const f2f = floorToFloor(floor);
  const hasAbove = !!floorAbove(house, floor);
  const placeType = useStore((s) => s.placeType);
  const placeRot = useStore((s) => s.placeRot);
  // Golvmaterial som SVG-mönster
  // Ett mönster per kombination av material och läggriktning
  const floorMats = useMemo(() => {
    const keys = new Map<string, { m: NonNullable<ReturnType<typeof getMaterial>>; rot: number }>();
    for (const t of floor.roomTags) {
      const m = t.floorMat ? getMaterial(house, t.floorMat) : null;
      if (m) keys.set(patternId(m.id, t.floorRot), { m, rot: t.floorRot ?? 0 });
    }
    return [...keys.entries()].map(([id, v]) => ({ id, ...v }));
  }, [floor.roomTags, house]);

  /**
   * Var en möbel hamnar: fäst mot vägg om möjligt, och sedan mot en möbel den brukar stå ihop med
   * (bänkskåp i rad, stolar runt bordet …). `label` säger vad den fäste mot.
   */
  const placeFurniture = (
    type: string,
    p: Point,
    rotation: number,
    free: boolean,
    size: { w: number; d: number },
    selfId: string | null = null,
  ): { center: Point; rotation: number; label?: string } => {
    const def = furnDef(type);
    const center = { x: Math.round(p.x / 10) * 10, y: Math.round(p.y / 10) * 10 };
    if (free) return { center, rotation };
    const base = (def?.wallSnap ? snapToWall(floor, p, size.d, Math.max(250, px(25))) : null) ?? { center, rotation };
    return snapToFurniture(floor, selfId, { type, ...size }, base, Math.max(200, px(20))) ?? base;
  };
  const [furnHint, setFurnHint] = useState<{ p: Point; label: string } | null>(null);
  // Shift-ruta för att markera flera (i planens mm)
  const [box, setBox] = useState<{ a: Point; b: Point } | null>(null);
  const [hover, setHover] = useState<{ raw: Point; snap: SnapResult } | null>(null);
  const [chain, setChain] = useState<{ start: Point; last: Point } | null>(null);
  const [rectStart, setRectStart] = useState<Point | null>(null);
  const [grundStart, setGrundStart] = useState<Point | null>(null);
  const [zoneStart, setZoneStart] = useState<Point | null>(null);
  const [zoneMsg, setZoneMsg] = useState<string | null>(null);
  const foundationKind = useStore((s) => s.foundationKind);
  const pavingKind = useStore((s) => s.pavingKind);
  const pavingMatSel = useStore((s) => s.pavingMat);
  const [pavePts, setPavePts] = useState<Point[]>([]);
  const [plotPts, setPlotPts] = useState<Point[]>([]);
  const plot = plotPoly(house);
  const plotInfo = plotCheck(house);
  const groundLevel = floor.level === 0;
  const lowestFloor = sortedFloors(house)[0]?.id === floor.id;
  const [typed, setTyped] = useState('');
  const [hoverNode, setHoverNode] = useState<Point | null>(null);
  const [dragJoint, setDragJoint] = useState<Point | null>(null);
  const [wallGuide, setWallGuide] = useState<{ a: Point; b: Point } | null>(null);
  const drag = useRef<Drag | null>(null);
  const placeEl = useStore((s) => s.placeEl);
  const showNotes = useStore((s) => s.showNotes);
  const noteDraft = useStore((s) => s.noteDraft);
  const underlayEdit = useStore((s) => s.underlayEdit);
  const [calHover, setCalHover] = useState<Point | null>(null);
  const doorKind = useStore((s) => s.doorKind);
  const pasting = useStore((s) => s.pasting);
  const clip = useStore((s) => s.clipOpening);
  const paste = pasting && clip ? clip : null;
  // Vad dörr-/fönsterverktyget sätter ut: en kopia när man klistrar in, annars en ny standarddörr/-fönster
  // Pardörr: en slagdörr med två dörrblad, 1,4 m bred
  const pardorr: Opening | null = !paste && tool === 'door' && doorKind === 'pardorr' ? { ...PARDORR, id: '', wallId: '', offset: 0, swing: 1, hingeAtStart: true } : null;
  const placeKind = paste ? paste.kind : tool === 'door' ? (doorKind === 'pardorr' ? 'dorr' : doorKind) : 'fonster';
  const placeWidth = paste ? paste.width : pardorr ? pardorr.width : undefined;
  const [elDrag, setElDrag] = useState<{ key: string; at: Point; along: Point; n: Point } | null>(null);
  const elPoints = useMemo(() => (tool === 'el' ? electricPoints(house).filter((p) => p.floorId === floor.id) : []), [tool, house, floor.id]);
  const space = useRef(false);
  const fitted = useRef(false);

  // Måttband: första punkten, och punkten under markören
  const [measureStart, setMeasureStart] = useState<Point | null>(null);
  /** En ny text med pil som dras ut: a = pilspetsen, b = texten */
  const [textNew, setTextNew] = useState<{ a: Point; b: Point } | null>(null);
  const textDraft = useStore((s) => s.textDraft);
  const roofWinSize = useStore((s) => s.roofWinSize);
  // Takfönstren på våningen – det översta först när man klickar
  const roofWins = useMemo(() => roofWindows(house).filter((w) => w.floor.id === floor.id), [house, floor.id]);
  const solar = tool === 'solceller' ? solarGroups(house) : [];
  const solarRoofs = useMemo(() => (tool === 'solceller' ? (roofModel(house)?.polys ?? []).filter((p) => p.kind === 'roof') : []), [house, tool]);
  /** Panelen under pekaren: den markerade gruppens tomma rutor går också att klicka på */
  const hitSolar = (p: Point) => {
    const id = selection?.kind === 'solar' ? selection.id : null;
    for (const g of solar) for (const q of g.panels) if (!q.blocked && (!q.off || g.f.id === id) && pointInPolygon(p, q.corners)) return { g, q };
    return null;
  };
  const hitRoofWin = (p: Point) => roofWins.slice().reverse().find((w) => pointInPolygon(p, w.hole)) ?? null;
  // Balkongerna på våningen, och de som sitter på våningen ovanför
  const balcSize = useStore((s) => s.balcSize);
  const allBalc = balconies(house);
  const balcs = allBalc.filter((x) => x.floor.id === floor.id);
  const balcsOver = allBalc.filter((x) => x.floor.level === floor.level + 1 && !x.problem);
  /** Balkongen under pekaren, och ett handtag om den redan är markerad */
  const hitBalc = (p: Point): { x: Balc; grab: BalcGrab } | null => {
    const sel = balcs.find((x) => selection?.kind === 'balcony' && selection.id === x.b.id);
    const h = sel && balcHandles(sel).find((q) => dist(q.p, p) < px(11));
    if (sel && h) return { x: sel, grab: h.grab };
    const x = balcs.slice().reverse().find((q) => pointInPolygon(p, q.poly));
    return x ? { x, grab: 'move' } : null;
  };
  const grabBalc = (hb: { x: Balc; grab: BalcGrab }, raw: Point) => {
    st().setSelection({ kind: 'balcony', id: hb.x.b.id });
    st().beginTransient();
    const sg = hb.grab === 'left' ? -1 : 1;
    // edge = den kant som ligger kvar när man drar i en sida
    const edge = -(sg * hb.x.b.width) / 2;
    drag.current = { kind: 'balcony', id: hb.x.b.id, grab: hb.grab, start: raw, c0: hb.x.c, edge, moved: false };
  };
  const [measureHover, setMeasureHover] = useState<MeasureSnap | null>(null);
  const measureTgt = useMemo(() => measureTargets(floor, wallPolys, f2f), [floor, wallPolys, f2f]);

  // Avbryt pågående ritning när verktyg byts
  useEffect(() => {
    setMeasureStart(null);
    setMeasureHover(null);
    setChain(null);
    setRectStart(null);
    setPavePts([]);
    setZoneStart(null);
    setZoneMsg(null);
    setTyped('');
  }, [tool]);

  // Storlek
  useEffect(() => {
    const el = svgRef.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return; // dold (3D-läge)
      st().setViewport(r.width, r.height);
      if (!fitted.current) {
        fitted.current = true;
        st().fitView();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [st]);

  // Zoom med scroll
  useEffect(() => {
    const el = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const sx = e.clientX - r.left;
      const sy = e.clientY - r.top;
      const v = st().view;
      const scale = Math.min(1.5, Math.max(0.004, v.scale * Math.exp(-e.deltaY * 0.0015)));
      const wx = (sx - v.ox) / v.scale;
      const wy = (sy - v.oy) / v.scale;
      st().setView({ scale, ox: sx - wx * scale, oy: sy - wy * scale });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [st]);

  const toWorld = (clientX: number, clientY: number): Point => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: (clientX - r.left - view.ox) / view.scale, y: (clientY - r.top - view.oy) / view.scale };
  };
  const toScreen = (p: Point) => ({ x: p.x * view.scale + view.ox, y: p.y * view.scale + view.oy });
  const px = (n: number) => n / view.scale; // skärmpixlar → mm

  const computeSnap = (raw: Point, exclude?: Point | null) =>
    snap(raw, floor, view.scale, { anchor: tool === 'wall' ? chain?.last : null, exclude, ghost });

  // ---------- Uppfart ----------
  const finishPave = (pts: Point[] = pavePts) => {
    // Dubbelklick ger två punkter på samma ställe – ta bort dem
    const clean = pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]) > 200);
    if (pavingKind === 'vag' && clean.length >= 2) {
      let id = '';
      st().apply((f) => {
        const r = addPaving(f, 'vag', pavingMatSel, clean, pavingNew(pavingMatSel));
        id = r.id;
        return r.floor;
      });
      st().setSelection({ kind: 'paving', id });
    }
    setPavePts([]);
  };

  // ---------- Tomtgräns ----------
  const roundPlot = (p: Point) => ({ x: Math.round(p.x / 100) * 100, y: Math.round(p.y / 100) * 100 });
  const finishPlot = (pts: Point[] = plotPts) => {
    const clean = pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]) > 200);
    if (clean.length > 3 && dist(clean[0], clean[clean.length - 1]) <= 200) clean.pop();
    if (clean.length >= 3) st().applyHouse((h) => ({ ...h, plot: { ...(h.plot ?? {}), pts: clean } }));
    setPlotPts([]);
  };
  /** Hörn i tomtgränsen nära punkten */
  const hitPlotPt = (p: Point) => (plot ? plot.findIndex((q) => dist(q, p) < px(9)) : -1);
  /** Sida i tomtgränsen nära punkten */
  const hitPlotSide = (p: Point) =>
    plot ? plot.findIndex((a, i) => projectOnSegment(p, a, plot[(i + 1) % plot.length]).dist < px(6)) : -1;

  // ---------- Väggritning ----------
  const endChain = () => {
    setChain(null);
    setTyped('');
  };

  const placeWallTo = (p: Point) => {
    if (!chain) return;
    if (dist(p, chain.last) < 50) return;
    st().apply((f) => asDrawn(f, addWalls(f, [[chain.last, p]], wallKind)));
    setTyped('');
    if (samePoint(p, chain.start)) endChain();
    else setChain({ start: chain.start, last: p });
  };

  const typedLength = () => {
    const v = parseFloat(typed.replace(',', '.'));
    return Number.isFinite(v) && v > 0 ? v * 1000 : null;
  };

  const commitTyped = () => {
    const L = typedLength();
    if (!chain || !L) return;
    let d = hover ? normalize(sub(hover.snap.p, chain.last)) : { x: 1, y: 0 };
    if (d.x === 0 && d.y === 0) d = { x: 1, y: 0 };
    placeWallTo({ x: Math.round(chain.last.x + d.x * L), y: Math.round(chain.last.y + d.y * L) });
  };

  /** Änden på ett mått under punkten (bara det markerade om onlySelected) */
  const measureEndAt = (raw: Point, onlySelected = false): { id: string; end: 'a' | 'b' } | null => {
    const sel = st().selection;
    for (const m of floor.measures ?? []) {
      if (onlySelected && !(sel?.kind === 'measure' && sel.id === m.id)) continue;
      if (dist(raw, m.a) < px(8)) return { id: m.id, end: 'a' };
      if (dist(raw, m.b) < px(8)) return { id: m.id, end: 'b' };
    }
    return null;
  };

  /** Det som går att markera bland flera under punkten (rum: väggarna runt och det som står i rummet) */
  const hitItems = (raw: Point): MultiItem[] => {
    const furn = (floor.furniture ?? []).filter((fu) => pointInPolygon(raw, furnCorners(fu))).sort((a, b) => furnTop(b) - furnTop(a))[0];
    if (furn) return [{ kind: 'furniture', id: furn.id }];
    const stair = (floor.stairs ?? []).find((s) => pointInPolygon(raw, stairGeometry(s, f2f).corners));
    if (stair) return [{ kind: 'stair', id: stair.id }];
    const wall = hitWall(floor, raw, px(3));
    if (wall) return [{ kind: 'wall', id: wall.id }];
    const zone = hitZone(floor, raw, px(4));
    if (zone) return [{ kind: 'zone', id: zone.id }];
    const room = roomAt(rooms, raw);
    if (groundLevel && (!room || room.type === 'ute')) {
      const pv = hitPaving(floor, raw);
      if (pv) return [{ kind: 'paving', id: pv.id }];
    }
    if (lowestFloor && (!room || room.type === 'ute')) {
      const fnd = hitFoundation(floor, raw);
      if (fnd) return [{ kind: 'foundation', id: fnd.id }];
    }
    if (room) return roomItems(floor, room);
    return [];
  };

  const deleteSelection = () => {
    const sel = st().selection;
    if (!sel) return;
    if (sel.kind === 'multi') return deleteSel();
    if (sel.kind === 'measure') st().apply((f) => deleteMeasure(f, sel.id));
    if (sel.kind === 'note') {
      st().apply((f) => deleteNoteOp(f, sel.id));
      st().setSelection(null);
    }
    if (sel.kind === 'text') {
      st().apply((f) => deleteText(f, sel.id));
      st().setSelection(null);
    }
    if (sel.kind === 'solar') {
      st().applyHouse((h) => deleteSolar(h, sel.id));
      st().setSelection(null);
    }
    if (sel.kind === 'balcony') {
      st().apply((f) => deleteBalcony(f, sel.id));
      st().setSelection(null);
    }
    if (sel.kind === 'roofwin') {
      st().apply((f) => deleteRoofWindow(f, sel.id));
      st().setSelection(null);
    }
    if (sel.kind === 'wall') st().apply((f) => deleteWall(f, sel.id));
    if (sel.kind === 'opening') st().apply((f) => deleteOpening(f, sel.id));
    if (sel.kind === 'stair') st().apply((f) => deleteStair(f, sel.id));
    if (sel.kind === 'foundation') st().apply((f) => deleteFoundation(f, sel.id));
    if (sel.kind === 'paving') st().apply((f) => deletePaving(f, sel.id));
    // Teknik går inte att ta bort – Delete flyttar tillbaka den till den automatiska platsen
    if (sel.kind === 'equip')
      st().applyHouse((h) => {
        const rest = { ...(h.equipment ?? {}) };
        delete rest[sel.key];
        return { ...h, equipment: rest };
      });
    if (sel.kind === 'furniture') st().apply((f) => deleteFurniture(f, sel.id));
    if (sel.kind === 'zone') st().apply((f) => deleteZone(f, sel.id));
    if (sel.kind === 'el') {
      const p = elPoints.find((x) => x.key === sel.key);
      if (p) st().apply((f) => removeElPoint(f, p));
    }
    if (sel.kind === 'room') {
      const r = roomAt(rooms, sel.at);
      if (r?.tag) st().apply((f) => deleteRoomTag(f, r.tag!.id));
    }
    st().setSelection(null);
  };

  // ---------- Tangentbord ----------
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) st().redo();
      else st().undo();
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      st().redo();
      return;
    }
    if (ctrl && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void saveHouse();
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'a' && tool === 'select') {
      e.preventDefault();
      setItems(allItems(floor));
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'c' && selToItems(st().selection).length) {
      if (copySel()) e.preventDefault();
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'v' && st().clipMulti) {
      e.preventDefault();
      pasteSel();
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'c') {
      const sel = st().selection;
      const o = sel?.kind === 'opening' ? floor.openings.find((x) => x.id === sel.id) : undefined;
      if (o) {
        e.preventDefault();
        st().copyOpening(o);
      }
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'v') {
      if (st().startPaste()) e.preventDefault();
      return;
    }
    if (ctrl) return;
    if (chain && /^[0-9]$/.test(e.key)) {
      setTyped((s) => s + e.key);
      return;
    }
    if (chain && (e.key === ',' || e.key === '.' || ['Comma', 'Period', 'NumpadDecimal'].includes(e.code))) {
      setTyped((s) => (s.includes(',') ? s : (s || '0') + ','));
      return;
    }
    switch (e.key) {
      case 'Enter':
        if (st().tool === 'uppfart') finishPave();
        else if (st().tool === 'tomt') finishPlot();
        else commitTyped();
        break;
      case 'Backspace':
        if (typed) setTyped((s) => s.slice(0, -1));
        else deleteSelection();
        break;
      case 'Delete':
        deleteSelection();
        break;
      case 'q':
      case 'Q':
      case 'e':
      case 'E': {
        // Shift = finare steg (15°)
        const step = e.shiftKey ? 15 : 90;
        const delta = e.key.toLowerCase() === 'q' ? -step : step;
        const sel = st().selection;
        // Väggar vrids bara i hela kvartsvarv (sneda hus räknas sämre); möbler m.m. går i 15°-steg
        if (sel?.kind === 'multi') rotateSel(sel.items.some((i) => i.kind === 'wall') ? Math.sign(delta) * 90 : delta);
        else if (tool === 'furniture') st().setPlaceRot((((placeRot + delta) % 360) + 360) % 360);
        else if (sel?.kind === 'furniture') {
          const fu = floor.furniture?.find((x) => x.id === sel.id);
          if (fu) st().apply((f) => updateFurniture(f, fu.id, { rotation: (((fu.rotation + delta) % 360) + 360) % 360 }));
        }
        break;
      }
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (st().selection?.kind !== 'multi') break;
        e.preventDefault();
        const s = e.shiftKey ? 100 : 10;
        const k = e.key;
        moveSel({ x: k === 'ArrowLeft' ? -s : k === 'ArrowRight' ? s : 0, y: k === 'ArrowUp' ? -s : k === 'ArrowDown' ? s : 0 });
        break;
      }
      case 'm':
      case 'M':
        st().setTool('furniture');
        break;
      case 'l':
      case 'L':
        st().setTool('el');
        break;
      case 'Escape':
        if (st().underlayEdit) st().setUnderlayEdit(null);
        else if (st().noteDraft) st().setNoteDraft(null);
        else if (st().textDraft) st().setTextDraft(null);
        else if (measureStart) setMeasureStart(null);
        else if (st().placeEl) st().setPlaceEl(null);
        else if (st().tool === 'furniture' && st().placeType) useStore.setState({ placeType: null });
        else if (st().pasting) st().setTool('select');
        else if (chain) endChain();
        else if (rectStart) setRectStart(null);
        else if (grundStart) setGrundStart(null);
        else if (pavePts.length) setPavePts([]);
        else if (plotPts.length) setPlotPts([]);
        else if (zoneStart) setZoneStart(null);
        else if (st().selection) st().setSelection(null);
        else st().setTool('select');
        break;
      case ' ':
        space.current = true;
        break;
      case 'v':
      case 'V':
        st().setTool('select');
        break;
      case 'w':
      case 'W':
        st().setTool('wall');
        break;
      case 'r':
      case 'R':
        st().setTool('rect');
        break;
      case 'd':
      case 'D':
        st().setTool('door');
        break;
      case 'f':
      case 'F':
        st().setTool('window');
        break;
      case 't':
      case 'T':
        st().setTool('stair');
        break;
      case 'g':
      case 'G':
        st().setTool('grund');
        break;
      case 'z':
      case 'Z':
        st().setTool('zon');
        break;
      case 'a':
      case 'A':
        st().setTool('matt');
        break;
      case 'n':
      case 'N':
        st().setTool('lapp');
        break;
      case 'x':
      case 'X':
        st().setTool('text');
        break;
      case 'b':
      case 'B':
        st().setTool('balkong');
        break;
      case 'u':
      case 'U':
        st().setTool('uppfart');
        break;
      case 'PageUp':
      case 'PageDown': {
        const target = house.floors.find((x) => x.level === floor.level + (e.key === 'PageUp' ? 1 : -1));
        if (target) st().setFloor(target.id);
        break;
      }
    }
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => keyHandler.current(e);
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ') space.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // ---------- Mus ----------
  const onPointerDown = (e: React.PointerEvent) => {
    // Släpp fokus från panelens fält så att kortkommandon fungerar direkt
    (document.activeElement as HTMLElement | null)?.blur?.();
    svgRef.current!.setPointerCapture(e.pointerId);
    const raw = toWorld(e.clientX, e.clientY);
    if (e.button === 1 || (e.button === 0 && space.current)) {
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: view.ox, oy: view.oy };
      return;
    }
    if (e.button === 2) {
      if (tool === 'uppfart') finishPave();
      if (tool === 'tomt') finishPlot();
      endChain();
      setRectStart(null);
      setZoneStart(null);
      return;
    }
    if (e.button !== 0) return;
    // Underlägget: flytta bilden eller klicka ut punkterna för skalan
    const ue = st().underlayEdit;
    if (ue && floor.underlay) {
      if (ue.mode === 'move') {
        st().beginTransient();
        drag.current = { kind: 'underlay', start: raw, c0: floor.underlay.c, moved: false };
        return;
      }
      const p = ue.a && !ue.b && e.shiftKey ? orthoFrom(ue.a, raw) : raw;
      if (!ue.a || ue.b) st().setUnderlayEdit({ mode: 'cal', a: p });
      else if (dist(p, ue.a) > px(5)) st().setUnderlayEdit({ mode: 'cal', a: ue.a, b: p });
      return;
    }
    const sn = computeSnap(raw);

    if (tool === 'wall') {
      if (!chain) setChain({ start: sn.p, last: sn.p });
      else placeWallTo(sn.p);
      return;
    }
    if (tool === 'tomt') {
      if (plot) {
        const hi = hitPlotPt(raw);
        if (hi >= 0) {
          st().beginTransient();
          drag.current = { kind: 'plotPt', index: hi, moved: false };
          return;
        }
        if (hitPlotSide(raw) >= 0) {
          st().beginTransient();
          drag.current = { kind: 'plot', start: raw, pts: plot, moved: false };
        }
        return;
      }
      const p = roundPlot(raw);
      if (plotPts.length >= 3 && dist(plotPts[0], raw) < px(10)) return finishPlot();
      setPlotPts((pts) => [...pts, p]);
      return;
    }
    if (tool === 'uppfart') {
      if (!groundLevel) return;
      const p = { x: Math.round(sn.p.x / 50) * 50, y: Math.round(sn.p.y / 50) * 50 };
      if (pavingKind === 'vag') {
        setPavePts((pts) => [...pts, p]);
        return;
      }
      if (!pavePts.length) {
        setPavePts([p]);
        return;
      }
      const a = pavePts[0];
      let id = '';
      if (pavingKind === 'rondell') {
        const r = Math.round(dist(a, p) / 100) * 100;
        const hard = isHard(pavingMatSel);
        if (r >= (hard ? 2500 : 300))
          st().apply((f) => {
            const res = addPaving(f, 'rondell', pavingMatSel, [a], { r, island: hard ? Math.min(PAVING_DEFAULT.island, r - 2500) : 0, edge: pavingNew(pavingMatSel).edge });
            id = res.id;
            return res.floor;
          });
      } else if (Math.abs(p.x - a.x) >= 300 && Math.abs(p.y - a.y) >= 300)
        st().apply((f) => {
          const res = addPaving(f, 'yta', pavingMatSel, [a, p], { r: isHard(pavingMatSel) ? PAVING_DEFAULT.corner : 500, edge: pavingNew(pavingMatSel).edge });
          id = res.id;
          return res.floor;
        });
      if (id) st().setSelection({ kind: 'paving', id });
      setPavePts([]);
      return;
    }
    if (tool === 'grund') {
      if (!lowestFloor) return;
      if (!grundStart) {
        // Klick på en befintlig grund markerar den (och den kan dras)
        const hit = hitFoundation(floor, raw);
        if (hit) {
          st().setSelection({ kind: 'foundation', id: hit.id });
          st().beginTransient();
          drag.current = { kind: 'foundation', id: hit.id, start: raw, a: hit.a, b: hit.b, moved: false };
          return;
        }
        setGrundStart(sn.p);
      } else {
        if (Math.abs(sn.p.x - grundStart.x) >= 300 && Math.abs(sn.p.y - grundStart.y) >= 300) {
          st().apply((f) => addFoundation(f, grundStart, sn.p, foundationKind));
          const added = activeFloorOf(null).foundations?.at(-1);
          if (added) st().setSelection({ kind: 'foundation', id: added.id });
        }
        setGrundStart(null);
      }
      return;
    }
    if (tool === 'solceller') {
      const hs = hitSolar(raw);
      if (!hs) return st().setSelection(null);
      const was = selection?.kind === 'solar' && selection.id === hs.g.f.id;
      st().setSelection({ kind: 'solar', id: hs.g.f.id });
      st().beginTransient();
      drag.current = { kind: 'solar', id: hs.g.f.id, start: raw, at0: hs.g.f.at, panel: hs.q.key, was, moved: false };
      return;
    }
    if (tool === 'balkong') {
      const hb = hitBalc(raw);
      if (hb) return grabBalc(hb, raw);
      if (floor.level < 1) return;
      const spot = balconySpot(floor, raw, balcSize.width, 3000, e.altKey ? 0 : 150);
      if (!spot) return st().setSelection(null);
      const r = addBalcony(floor, { ...balcSize, ...spot });
      st().apply(() => r.floor);
      st().setSelection({ kind: 'balcony', id: r.id });
      return;
    }
    if (tool === 'takfonster') {
      const hw = hitRoofWin(raw);
      if (hw) {
        st().setSelection({ kind: 'roofwin', id: hw.rw.id });
        st().beginTransient();
        drag.current = { kind: 'roofwin', id: hw.rw.id, start: raw, at0: hw.rw.at, moved: false };
        return;
      }
      const r = addRoofWindow(floor, raw, roofWinSize);
      st().apply(() => r.floor);
      st().setSelection({ kind: 'roofwin', id: r.id });
      return;
    }
    if (tool === 'text') {
      // Klick på en text markerar den (och den går att dra), annars börjar en ny text här (dra = med pil)
      const ht = hitText(floor, raw, px(5));
      if (ht) {
        st().setSelection({ kind: 'text', id: ht.t.id });
        st().beginTransient();
        drag.current = ht.part === 'tip' ? { kind: 'textTip', id: ht.t.id, moved: false } : { kind: 'text', id: ht.t.id, start: raw, at0: ht.t.at, moved: false };
        return;
      }
      st().setTextDraft(null);
      drag.current = { kind: 'textNew', start: raw };
      setTextNew({ a: raw, b: raw });
      return;
    }
    if (tool === 'lapp') {
      // Klick på en lapp markerar den (och den går att dra), annars börjar en ny lapp här
      const hn = hitNote(floor, raw, px(13), px(20));
      if (hn) {
        st().setSelection({ kind: 'note', id: hn.id });
        st().beginTransient();
        drag.current = { kind: 'note', id: hn.id, start: raw, at0: hn.at, moved: false };
        return;
      }
      st().setNoteDraft(raw);
      return;
    }
    if (tool === 'matt') {
      // Dra i en ände på ett befintligt mått
      const end = measureStart ? null : measureEndAt(raw);
      if (end) {
        st().setSelection({ kind: 'measure', id: end.id });
        st().beginTransient();
        drag.current = { kind: 'measureEnd', id: end.id, end: end.end, moved: false };
        return;
      }
      const sn = e.altKey ? { p: raw, kind: 'free' as const } : measureSnap(raw, measureTgt, px(10), measureStart, e.shiftKey);
      if (!measureStart) {
        setMeasureStart(sn.p);
        return;
      }
      if (dist(sn.p, measureStart) >= 5) {
        let id = '';
        st().apply((f) => {
          const r = addMeasure(f, measureStart, sn.p);
          id = r.id;
          return r.floor;
        });
        st().setSelection({ kind: 'measure', id });
      }
      setMeasureStart(null);
      return;
    }
    if (tool === 'zon') {
      // Klick på en befintlig zongräns markerar den
      if (!zoneStart) {
        const hz = hitZone(floor, raw, px(5));
        if (hz && !zoneEndOnWall(floor, sn.p)) {
          st().setSelection({ kind: 'zone', id: hz.id });
          return;
        }
        if (!zoneEndOnWall(floor, sn.p) && !hitZone(floor, sn.p, 60)) {
          setZoneMsg('Zongränsen ska börja på en vägg (eller på en annan zongräns).');
          return;
        }
        setZoneMsg(null);
        setZoneStart(sn.p);
        return;
      }
      if (dist(sn.p, zoneStart) < 300) return;
      if (!zoneEndOnWall(floor, sn.p) && !hitZone(floor, sn.p, 60)) {
        setZoneMsg('Zongränsen ska sluta på en vägg (eller på en annan zongräns) – annars delas inte rummet.');
        return;
      }
      let id = '';
      st().apply((f) => {
        const r = addZone(f, zoneStart, sn.p);
        id = r.id;
        return r.floor;
      });
      setZoneStart(null);
      setZoneMsg(null);
      st().setSelection({ kind: 'zone', id });
      return;
    }
    if (tool === 'rect') {
      if (!rectStart) setRectStart(sn.p);
      else {
        if (Math.abs(sn.p.x - rectStart.x) >= 300 && Math.abs(sn.p.y - rectStart.y) >= 300)
          st().apply((f) => asDrawn(f, addRectangle(f, rectStart, sn.p, wallKind)));
        setRectStart(null);
      }
      return;
    }
    if (tool === 'furniture') {
      if (!placeType) return;
      const def = furnDef(placeType)!;
      const pl = placeFurniture(placeType, raw, placeRot, e.altKey, def);
      // Verktyget och möbeltypen ligger kvar, så att man kan ställa ut flera i rad
      st().apply((f) => {
        const r = addFurniture(f, placeType, pl.center, pl.rotation);
        return r ? r.floor : f;
      });
      return;
    }
    if (tool === 'stair') {
      const p = { x: Math.round(sn.p.x / 50) * 50, y: Math.round(sn.p.y / 50) * 50 };
      st().apply((f) => addStair(f, p));
      const added = activeFloorOf(null).stairs?.at(-1);
      st().setTool('select');
      if (added) st().setSelection({ kind: 'stair', id: added.id });
      return;
    }
    if (tool === 'door' || tool === 'window') {
      const pl = openingPlacement(floor, raw, placeKind, view.scale, placeWidth);
      if (pl?.valid)
        st().apply((f) =>
          paste || pardorr
            ? addOpeningCopy(f, pl.wall.id, (paste ?? pardorr)!, pl.offset, pl.swing, pl.hingeAtStart)
            : addOpening(f, pl.wall.id, placeKind, pl.offset, pl.swing, pl.hingeAtStart),
        );
      return;
    }

    if (tool === 'el') {
      if (placeEl) {
        const sn = snapElPoint(floor, raw, placeEl, px(25));
        if (sn) {
          let id = '';
          st().apply((f) => {
            const r = addElDevice(f, { kind: placeEl, ...sn });
            id = r.id;
            return r.floor;
          });
          st().setSelection({ kind: 'el', key: `user:${id}` });
        }
        return;
      }
      let hitP: ElPoint | null = null;
      let bd = px(10);
      for (const p of elPoints) {
        const dd = dist(p.at, raw);
        if (dd < bd) {
          bd = dd;
          hitP = p;
        }
      }
      if (hitP) {
        st().setSelection({ kind: 'el', key: hitP.key });
        drag.current = { kind: 'el', key: hitP.key, start: raw, moved: false };
        return;
      }
      st().setSelection(null);
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: view.ox, oy: view.oy };
      return;
    }

    // Shift: lägg till eller ta bort ur markeringen – klick på en sak, eller dra en ruta
    if (e.shiftKey) {
      drag.current = { kind: 'box', start: raw, hit: hitItems(raw), boxing: false };
      return;
    }
    // Flera markerade: dra i någon av dem flyttar alla
    const selM = st().selection;
    if (selM?.kind === 'multi') {
      const keys = new Set(selM.items.map(itemKey));
      const onSel = hitItems(raw).some((i) => keys.has(itemKey(i))) || wholeRooms(floor, selM.items, rooms).some((r) => pointInPolygon(raw, r.outline));
      if (onSel) {
        st().beginTransient();
        drag.current = { kind: 'multi', start: raw, items: selM.items, d: { x: 0, y: 0 }, moved: false };
        return;
      }
    }

    // Anteckningar ligger överst: klick markerar, dra flyttar
    if (showNotes) {
      const hn = hitNote(floor, raw, px(13), px(20));
      if (hn) {
        st().setSelection({ kind: 'note', id: hn.id });
        st().beginTransient();
        drag.current = { kind: 'note', id: hn.id, start: raw, at0: hn.at, moved: false };
        return;
      }
    }

    // Texter och pilar: klick markerar, dra flyttar (pilspetsen för sig)
    {
      const ht = hitText(floor, raw, px(5));
      if (ht) {
        st().setSelection({ kind: 'text', id: ht.t.id });
        st().beginTransient();
        drag.current = ht.part === 'tip' ? { kind: 'textTip', id: ht.t.id, moved: false } : { kind: 'text', id: ht.t.id, start: raw, at0: ht.t.at, moved: false };
        return;
      }
    }

    // Balkonger ligger utanför huset: handtag på den markerade, annars bara där inget annat ligger
    if (balcs.length) {
      const hb = hitBalc(raw);
      const cur = st().selection;
      if (hb && ((cur?.kind === 'balcony' && cur.id === hb.x.b.id) || !hitItems(raw).length)) return grabBalc(hb, raw);
    }

    // Takfönster: klick i det markerade flyttar det. Annars väljs det som ligger under (möbler) först
    if (roofWins.length) {
      const cur = st().selection;
      const w = hitRoofWin(raw);
      if (w && (cur?.kind === 'roofwin' ? cur.id === w.rw.id : !hitItems(raw).length)) {
        st().setSelection({ kind: 'roofwin', id: w.rw.id });
        st().beginTransient();
        drag.current = { kind: 'roofwin', id: w.rw.id, start: raw, at0: w.rw.at, moved: false };
        return;
      }
    }

    // Mått: dra i ändarna på det markerade, klicka på linjen för att markera
    {
      const end = measureEndAt(raw, true);
      if (end) {
        st().beginTransient();
        drag.current = { kind: 'measureEnd', id: end.id, end: end.end, moved: false };
        return;
      }
      const hm = hitMeasure(floor, raw, px(5));
      if (hm) {
        st().setSelection({ kind: 'measure', id: hm.id });
        return;
      }
    }

    // Vridhandtag på markerad möbel
    const sel0 = st().selection;
    if (sel0?.kind === 'furniture') {
      const fu = floor.furniture?.find((x) => x.id === sel0.id);
      if (fu && dist(raw, furnHandle(fu, px(22))) < px(9)) {
        st().beginTransient();
        drag.current = { kind: 'furnRotate', id: fu.id, center: fu.center, moved: false };
        return;
      }
    }

    // Ände på markerad zongräns
    if (sel0?.kind === 'zone') {
      const z = floor.zones?.find((x) => x.id === sel0.id);
      const end = z && (dist(raw, z.a) < px(8) ? 'a' : dist(raw, z.b) < px(8) ? 'b' : null);
      if (z && end) {
        st().beginTransient();
        drag.current = { kind: 'zoneEnd', id: z.id, end, moved: false };
        return;
      }
    }

    // Markera
    const node = hitNode(floor, raw, px(8));
    if (node) {
      st().beginTransient();
      drag.current = { kind: 'node', from: node, moved: false };
      return;
    }
    const op = hitOpening(floor, raw, px(3));
    if (op) {
      st().setSelection({ kind: 'opening', id: op.id });
      st().beginTransient();
      drag.current = { kind: 'opening', id: op.id, moved: false };
      return;
    }
    // Teknik (fördelarskåp, elcentral, värmepump …)
    const eqHit = equip.slice().reverse().find((e) => pointInPolygon(raw, equipCorners(e)));
    if (eqHit) {
      st().setSelection({ kind: 'equip', key: eqHit.key });
      drag.current = { kind: 'equip', e: eqHit, start: raw, moved: false };
      return;
    }
    // Möbler ligger överst – högsta först (t.ex. en lampa på ett bord)
    const furn = (floor.furniture ?? [])
      .map((fu, i) => ({ fu, i, top: furnTop(fu) }))
      .filter((x) => pointInPolygon(raw, furnCorners(x.fu)))
      .sort((a, b) => b.top - a.top || b.i - a.i)[0]?.fu;
    if (furn) {
      st().setSelection({ kind: 'furniture', id: furn.id });
      st().beginTransient();
      drag.current = { kind: 'furniture', id: furn.id, start: raw, center: furn.center, rotation: furn.rotation, moved: false };
      return;
    }
    const stair = (floor.stairs ?? []).find((s) => pointInPolygon(raw, stairGeometry(s, f2f).corners));
    if (stair) {
      st().setSelection({ kind: 'stair', id: stair.id });
      st().beginTransient();
      drag.current = { kind: 'stair', id: stair.id, start: raw, center: stair.center, moved: false };
      return;
    }
    const wall = hitWall(floor, raw, px(3));
    if (wall) {
      st().setSelection({ kind: 'wall', id: wall.id });
      const chainWalls = collinearChain(floor, wall);
      const nodes: Point[] = [];
      for (const w of chainWalls) for (const p of [w.a, w.b]) if (!nodes.some((n) => samePoint(n, p))) nodes.push(p);
      st().beginTransient();
      const breakNodes = nodes.filter((n) => isBreak(floor, n));
      drag.current = { kind: 'wall', start: raw, normal: leftNormal(wallDir(wall)), nodes, chainIds: chainWalls.map((w) => w.id), breakNodes, moved: false };
      return;
    }
    const zone = hitZone(floor, raw, px(4));
    if (zone) {
      st().setSelection({ kind: 'zone', id: zone.id });
      return;
    }
    const room = roomAt(rooms, raw);
    // Uppfart: handtagen på den markerade, annars hela ytan (bara utanför huset)
    if (groundLevel) {
      const sp = selection?.kind === 'paving' ? (floor.paving ?? []).find((x) => x.id === selection.id) : undefined;
      const hi = sp ? sp.pts.findIndex((q) => dist(q, raw) < px(9)) : -1;
      if (sp && hi >= 0) {
        st().beginTransient();
        drag.current = { kind: 'pavePt', id: sp.id, index: hi, moved: false };
        return;
      }
      const pv = !room || room.type === 'ute' ? hitPaving(floor, raw) : undefined;
      if (pv) {
        st().setSelection({ kind: 'paving', id: pv.id });
        st().beginTransient();
        drag.current = { kind: 'paving', id: pv.id, start: raw, pts: pv.pts, moved: false };
        return;
      }
    }
    // En egen grund under ett rum markeras med Grund-verktyget; utanför huset (eller i en innergård) går det direkt
    const fnd = lowestFloor && (!room || room.type === 'ute') ? hitFoundation(floor, raw) : undefined;
    if (fnd) {
      st().setSelection({ kind: 'foundation', id: fnd.id });
      st().beginTransient();
      drag.current = { kind: 'foundation', id: fnd.id, start: raw, a: fnd.a, b: fnd.b, moved: false };
      return;
    }
    if (room) {
      st().setSelection({ kind: 'room', at: room.label });
      return;
    }
    st().setSelection(null);
    drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: view.ox, oy: view.oy };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const raw = toWorld(e.clientX, e.clientY);
    const d = drag.current;
    if (d?.kind === 'pan') {
      st().setView({ ...view, ox: d.ox + e.clientX - d.sx, oy: d.oy + e.clientY - d.sy });
      return;
    }
    if (d?.kind === 'node') {
      const base = activeFloorOf(st().transientBase);
      const sn = snap(raw, base, view.scale, { exclude: d.from, ghost: e.altKey ? null : ghost });
      d.moved = d.moved || !samePoint(sn.p, d.from);
      st().transient((f) => moveNodes(f, [{ from: d.from, to: sn.p }]));
      setHover({ raw, snap: sn });
      return;
    }
    if (d?.kind === 'underlay') {
      d.moved = true;
      const c = { x: Math.round(d.c0.x + raw.x - d.start.x), y: Math.round(d.c0.y + raw.y - d.start.y) };
      st().transient((f) => patchUnderlay(f, { c }));
      return;
    }
    if (d?.kind === 'solar') {
      if (!d.moved && dist(raw, d.start) < px(4)) return;
      d.moved = true;
      const r = (v: number) => (e.altKey ? Math.round(v) : Math.round(v / 10) * 10);
      const at = { x: r(d.at0.x + raw.x - d.start.x), y: r(d.at0.y + raw.y - d.start.y) };
      st().transientHouse((h) => updateSolar(h, d.id, { at }));
      return;
    }
    if (d?.kind === 'balcony') {
      if (!d.moved && dist(raw, d.start) < px(4)) return;
      const x = balconies(st().house).find((q) => q.b.id === d.id);
      if (!x) return;
      d.moved = true;
      const r = (v: number) => (e.altKey ? Math.round(v) : Math.round(v / 50) * 50);
      if (d.grab === 'move') {
        const spot = balconySpot(floor, add(d.c0, sub(raw, d.start)), x.b.width, 1e6, e.altKey ? 0 : 150);
        if (spot) st().transient((f) => updateBalcony(f, d.id, spot));
      } else if (d.grab === 'depth') {
        const depth = Math.max(BALC.minD, Math.min(BALC.maxD, r(dot(sub(raw, d.c0), x.out))));
        st().transient((f) => updateBalcony(f, d.id, { depth }));
      } else {
        const sg = d.grab === 'left' ? -1 : 1;
        const width = Math.max(BALC.minW, Math.min(BALC.maxW, r(sg * (dot(sub(raw, d.c0), x.u) - d.edge))));
        // Mitten hamnar halva bredden från kanten som ligger kvar
        const shift = d.edge + (sg * width) / 2 - dot(sub(x.c, d.c0), x.u);
        st().transient((f) => updateBalcony(f, d.id, { width, offset: Math.round(x.b.offset + shift) }));
      }
      return;
    }
    if (d?.kind === 'roofwin') {
      if (!d.moved && dist(raw, d.start) < px(4)) return;
      d.moved = true;
      // Hela centimeter, eller fritt med Alt
      const r = (v: number) => (e.altKey ? Math.round(v) : Math.round(v / 10) * 10);
      const at = { x: r(d.at0.x + raw.x - d.start.x), y: r(d.at0.y + raw.y - d.start.y) };
      st().transient((f) => updateRoofWindow(f, d.id, { at }));
      return;
    }
    if (d?.kind === 'text') {
      if (!d.moved && dist(raw, d.start) < px(4)) return;
      d.moved = true;
      const at = { x: Math.round(d.at0.x + raw.x - d.start.x), y: Math.round(d.at0.y + raw.y - d.start.y) };
      st().transient((f) => updateText(f, d.id, { at }));
      return;
    }
    if (d?.kind === 'textTip') {
      d.moved = true;
      st().transient((f) => updateText(f, d.id, { arrow: { x: Math.round(raw.x), y: Math.round(raw.y) } }));
      return;
    }
    if (d?.kind === 'textNew') {
      setTextNew({ a: d.start, b: raw });
      return;
    }
    if (d?.kind === 'note') {
      if (!d.moved && dist(raw, d.start) < px(4)) return;
      d.moved = true;
      const at = { x: Math.round(d.at0.x + raw.x - d.start.x), y: Math.round(d.at0.y + raw.y - d.start.y) };
      st().transient((f) => updateNote(f, d.id, { at }));
      return;
    }
    if (d?.kind === 'measureEnd') {
      const m = activeFloorOf(st().transientBase).measures?.find((x) => x.id === d.id);
      if (!m) return;
      const other = d.end === 'a' ? m.b : m.a;
      const sn = e.altKey ? { p: raw, kind: 'free' as const } : measureSnap(raw, measureTgt, px(10), other, e.shiftKey);
      d.moved = true;
      setMeasureHover(sn);
      st().transient((f) => updateMeasure(f, d.id, { [d.end]: sn.p }));
      return;
    }
    if (d?.kind === 'box') {
      if (!d.boxing && dist(raw, d.start) > px(5)) d.boxing = true;
      if (d.boxing) setBox({ a: d.start, b: raw });
      return;
    }
    if (d?.kind === 'multi') {
      const step = view.scale > 0.6 ? 10 : 50;
      const dd = { x: Math.round((raw.x - d.start.x) / step) * step, y: Math.round((raw.y - d.start.y) / step) * step };
      if (dd.x === d.d.x && dd.y === d.d.y) return;
      d.d = dd;
      d.moved = dd.x !== 0 || dd.y !== 0;
      st().transient((f) => transformItems(f, d.items, { kind: 'move', d: dd }, false).floor);
      return;
    }
    if (d?.kind === 'zoneEnd') {
      const base = activeFloorOf(st().transientBase);
      const sn = snap(raw, base, view.scale, {});
      d.moved = true;
      st().transient((f) => updateZone(f, d.id, { [d.end]: { x: Math.round(sn.p.x), y: Math.round(sn.p.y) } }));
      setHover({ raw, snap: sn });
      return;
    }
    if (d?.kind === 'wall') {
      const delta = dot(sub(raw, d.start), d.normal);
      const step = view.scale > 0.6 ? 10 : 50;
      let dd = Math.round(delta / step) * step;
      // Snäpp mot en parallell vägg på våningen under (Alt stänger av)
      let guide: { a: Point; b: Point } | null = null;
      if (ghost && !e.altKey) {
        const n0 = d.nodes[0];
        const u = { x: d.normal.y, y: -d.normal.x };
        const ext = d.nodes.map((p) => dot(sub(p, n0), u));
        const lo = Math.min(...ext);
        const hi = Math.max(...ext);
        let bestD = px(20);
        for (const gw of ghost.walls) {
          if (Math.abs(cross(wallDir(gw), u)) > 1e-3) continue;
          const g0 = dot(sub(gw.a, n0), u);
          const g1 = dot(sub(gw.b, n0), u);
          if (Math.max(g0, g1) < lo - 1 || Math.min(g0, g1) > hi + 1) continue; // ingen överlappning
          const off = dot(sub(gw.a, n0), d.normal);
          if (Math.abs(off - delta) < bestD) {
            bestD = Math.abs(off - delta);
            dd = Math.round(off);
            guide = { a: gw.a, b: gw.b };
          }
        }
      }
      setWallGuide(guide);
      d.moved = d.moved || dd !== 0;
      const off = mul(d.normal, dd);
      st().transient((f) => pushWalls(f, d.chainIds, d.nodes, off, d.breakNodes));
      return;
    }
    if (d?.kind === 'el') {
      const p = elPoints.find((x) => x.key === d.key);
      if (!p || (!d.moved && dist(raw, d.start) < px(3))) return;
      d.moved = true;
      const sn = snapElPoint(floor, raw, p.kind, px(25), p.out);
      if (sn) setElDrag({ key: d.key, ...sn });
      return;
    }
    if (d?.kind === 'furnRotate') {
      const a = (Math.atan2(raw.y - d.center.y, raw.x - d.center.x) * 180) / Math.PI + 90;
      // Fäst i 15°-steg, håll Shift för fri vinkel
      const r = e.shiftKey ? Math.round(a) : Math.round(a / 15) * 15;
      d.moved = true;
      st().transient((f) => updateFurniture(f, d.id, { rotation: ((r % 360) + 360) % 360 }));
      return;
    }
    if (d?.kind === 'furniture') {
      const fu = activeFloorOf(st().transientBase).furniture?.find((x) => x.id === d.id);
      if (!fu) return;
      const target = { x: d.center.x + raw.x - d.start.x, y: d.center.y + raw.y - d.start.y };
      const pl = placeFurniture(fu.type, target, d.rotation, e.altKey, fu, fu.id);
      d.moved = d.moved || Math.hypot(raw.x - d.start.x, raw.y - d.start.y) > px(3);
      if (d.moved) {
        st().transient((f) => updateFurniture(f, d.id, { center: pl.center, rotation: pl.rotation }));
        setFurnHint(pl.label ? { p: pl.center, label: pl.label } : null);
      }
      return;
    }
    if (d?.kind === 'equip') {
      d.moved = d.moved || dist(raw, d.start) > px(4);
      if (d.moved) setEquipDrag({ key: d.e.key, ...snapEquip(d.e, add(d.e.c, sub(raw, d.start)), e.altKey) });
      return;
    }
    if (d?.kind === 'paving') {
      const dx = Math.round((raw.x - d.start.x) / 50) * 50;
      const dy = Math.round((raw.y - d.start.y) / 50) * 50;
      d.moved = d.moved || dx !== 0 || dy !== 0;
      if (d.moved) st().transient((f) => updatePaving(f, d.id, { pts: d.pts.map((q) => ({ x: q.x + dx, y: q.y + dy })) }));
      return;
    }
    if (d?.kind === 'plotPt') {
      const q = roundPlot(raw);
      d.moved = true;
      st().transientHouse((h) => (h.plot ? { ...h, plot: { ...h.plot, pts: h.plot.pts.map((p, i) => (i === d.index ? q : p)) } } : h));
      return;
    }
    if (d?.kind === 'plot') {
      const dx = Math.round((raw.x - d.start.x) / 100) * 100;
      const dy = Math.round((raw.y - d.start.y) / 100) * 100;
      d.moved = d.moved || dx !== 0 || dy !== 0;
      if (d.moved) st().transientHouse((h) => (h.plot ? { ...h, plot: { ...h.plot, pts: d.pts.map((q) => ({ x: q.x + dx, y: q.y + dy })) } } : h));
      return;
    }
    if (d?.kind === 'pavePt') {
      const pv = (activeFloorOf(st().transientBase).paving ?? []).find((x) => x.id === d.id);
      if (!pv) return;
      const q = { x: Math.round(raw.x / 50) * 50, y: Math.round(raw.y / 50) * 50 };
      d.moved = true;
      st().transient((f) => updatePaving(f, d.id, { pts: pv.pts.map((p, i) => (i === d.index ? q : p)) }));
      return;
    }
    if (d?.kind === 'foundation') {
      const dx = Math.round((raw.x - d.start.x) / 50) * 50;
      const dy = Math.round((raw.y - d.start.y) / 50) * 50;
      d.moved = d.moved || dx !== 0 || dy !== 0;
      if (d.moved)
        st().transient((f) => updateFoundation(f, d.id, { a: { x: d.a.x + dx, y: d.a.y + dy }, b: { x: d.b.x + dx, y: d.b.y + dy } }));
      return;
    }
    if (d?.kind === 'stair') {
      const dx = Math.round((raw.x - d.start.x) / 50) * 50;
      const dy = Math.round((raw.y - d.start.y) / 50) * 50;
      d.moved = d.moved || dx !== 0 || dy !== 0;
      st().transient((f) => updateStair(f, d.id, { center: { x: d.center.x + dx, y: d.center.y + dy } }));
      return;
    }
    if (d?.kind === 'opening') {
      const base = activeFloorOf(st().transientBase);
      const o = base.openings.find((x) => x.id === d.id);
      const w = o && base.walls.find((x) => x.id === o.wallId);
      if (o && w) {
        const along = Math.round(dot(sub(raw, w.a), wallDir(w)) / 10) * 10;
        const L = wallLength(w);
        const sn = snapOpeningOffset(base, w, Math.max(o.width / 2, Math.min(L - o.width / 2, along)), o.width, view.scale, o.id);
        const offset = sn.offset;
        setDragJoint(sn.jointAt === null ? null : add(w.a, mul(wallDir(w), sn.jointAt)));
        const blocked = base.openings.some(
          (x) => x.id !== o.id && x.wallId === w.id && Math.abs(x.offset - offset) < (x.width + o.width) / 2,
        );
        if (!blocked) {
          d.moved = true;
          st().transient((f) => updateOpening(f, o.id, { offset }));
        }
      }
      return;
    }
    if (underlayEdit?.mode === 'cal') setCalHover(underlayEdit.a && !underlayEdit.b && e.shiftKey ? orthoFrom(underlayEdit.a, raw) : raw);
    if (tool === 'matt') setMeasureHover(e.altKey ? { p: raw, kind: 'free' } : measureSnap(raw, measureTgt, px(10), measureStart, e.shiftKey));
    setHover({ raw, snap: computeSnap(raw) });
    setHoverNode(tool === 'select' ? hitNode(floor, raw, px(8)) : null);
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    setDragJoint(null);
    setWallGuide(null);
    if (d?.kind === 'textNew') {
      const tn = textNew;
      setTextNew(null);
      const r = (p: Point) => ({ x: Math.round(p.x), y: Math.round(p.y) });
      if (tn && dist(tn.a, tn.b) > px(12)) st().setTextDraft({ at: r(tn.b), arrow: r(tn.a) });
      else st().setTextDraft({ at: r(d.start) });
      return;
    }
    if (d?.kind === 'el') {
      const p = elPoints.find((x) => x.key === d.key);
      const dr = elDrag;
      setElDrag(null);
      if (d.moved && p && dr) {
        let id = '';
        st().apply((f) => {
          const r = moveElPoint(f, p, { at: dr.at, along: dr.along, n: dr.n });
          id = r.id;
          return r.floor;
        });
        st().setSelection({ kind: 'el', key: `user:${id}` });
      }
      return;
    }
    if (d?.kind === 'equip') {
      const pr = equipDrag;
      if (d.moved && pr && pr.key === d.e.key) st().applyHouse((h) => ({ ...h, equipment: { ...(h.equipment ?? {}), [d.e.key]: toPlace({ ...pr, floorId: d.e.floorId }) } }));
      setEquipDrag(null);
      return;
    }
    if (d?.kind === 'box') {
      setBox(null);
      const cur = selToItems(st().selection);
      if (d.boxing) setItems(addItems(cur, itemsInBox(floor, d.start, box?.b ?? d.start)));
      else if (d.hit.length) setItems(toggleItems(cur, d.hit));
      return;
    }
    if (d?.kind === 'multi') {
      st().cancelTransient();
      if (d.moved) moveSel(d.d);
      return;
    }
    if (!d || d.kind === 'pan') return;
    // Klick på en panel i den markerade gruppen: ta bort den eller lägg tillbaka den
    if (d.kind === 'solar' && !d.moved) {
      st().cancelTransient();
      if (d.was) st().applyHouse((h) => togglePanel(h, d.id, d.panel));
      return;
    }
    setFurnHint(null);
    if (d.moved) st().endTransient(d.kind === 'zoneEnd' || d.kind === 'measureEnd' || d.kind === 'note' || d.kind === 'text' || d.kind === 'textTip' || d.kind === 'roofwin' || d.kind === 'balcony' || d.kind === 'solar' || d.kind === 'underlay' || d.kind === 'opening' || d.kind === 'stair' || d.kind === 'furniture' || d.kind === 'furnRotate' || d.kind === 'foundation' || d.kind === 'paving' || d.kind === 'pavePt' || d.kind === 'plotPt' || d.kind === 'plot' ? undefined : normalizeFloor);
    else st().cancelTransient();
  };

  // ---------- Rendering ----------
  const selRoom = selection?.kind === 'room' ? roomAt(rooms, selection.at) : null;
  const selWall = selection?.kind === 'wall' ? floor.walls.find((w) => w.id === selection.id) : undefined;
  const selOpening = selection?.kind === 'opening' ? floor.openings.find((o) => o.id === selection.id) : undefined;
  const selStairId = selection?.kind === 'stair' ? selection.id : null;
  const selFurnId = selection?.kind === 'furniture' ? selection.id : null;
  const multi = selection?.kind === 'multi' ? selection.items : null;
  const multiKeys = new Set((multi ?? []).map(itemKey));
  const inMulti = (kind: MultiItem['kind'], id: string) => multiKeys.has(`${kind}:${id}`);
  const multiBox = multi ? itemsBox(floor, multi, f2f) : null;

  const gridMinor = 100 * view.scale >= 8 ? 100 : 1000 * view.scale >= 8 ? 1000 : 5000;
  const gridMajor = gridMinor === 100 ? 1000 : gridMinor * 5;

  const placement =
    (tool === 'door' || tool === 'window') && hover
      ? openingPlacement(floor, hover.raw, placeKind, view.scale, placeWidth)
      : null;

  const hint =
    underlayEdit
      ? underlayEdit.mode === 'move'
        ? HINTS.underlayMove
        : !underlayEdit.a
          ? HINTS.underlayA
          : !underlayEdit.b
            ? HINTS.underlayB
            : HINTS.underlayLen
    : tool === 'wall'
      ? chain
        ? HINTS.wallNext
        : HINTS.wallStart
      : tool === 'rect'
        ? rectStart
          ? HINTS.rectNext
          : HINTS.rect
        : tool === 'furniture'
          ? placeType
            ? HINTS.furniture
            : HINTS.furniturePick
          : tool === 'el'
            ? placeEl
              ? HINTS.elPlace
              : HINTS.el
            : tool === 'lapp'
              ? HINTS.lapp
            : tool === 'text'
              ? HINTS.text
            : tool === 'solceller'
              ? HINTS.solceller
            : tool === 'balkong'
              ? floor.level < 1 ? HINTS.balkongUpper : HINTS.balkong
            : tool === 'takfonster'
              ? HINTS.takfonster
            : tool === 'matt'
              ? measureStart
                ? HINTS.mattNext
                : HINTS.matt
            : tool === 'zon'
              ? (zoneMsg ?? (zoneStart ? HINTS.zonNext : HINTS.zon))
            : tool === 'uppfart'
              ? !groundLevel
                ? HINTS.uppfartUpper
                : (PAVING_KINDS.find((k) => k.id === pavingKind)?.hint ?? HINTS.uppfart)
            : tool === 'tomt'
              ? plot ? HINTS.tomtEdit : HINTS.tomt
            : tool === 'grund'
              ? !lowestFloor
                ? HINTS.grundUpper
                : grundStart
                  ? HINTS.grundNext
                  : HINTS.grund
            : paste
              ? HINTS.paste
              : tool === 'select' && selection?.kind === 'multi'
                ? HINTS.multi
                : HINTS[tool];

  const previewEnd = hover?.snap.p;

  return (
    <div className="editor">
      <FloorBar />
      <svg
        ref={svgRef}
        className={`plan tool-${tool}${hoverNode ? ' over-node' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={(e) => {
          if (tool === 'wall') return endChain();
          if (tool === 'uppfart') return finishPave();
          if (tool === 'tomt') {
            if (!plot) return finishPlot();
            const raw = toWorld(e.clientX, e.clientY);
            const hi = hitPlotPt(raw);
            if (hi >= 0 && plot.length > 3) st().applyHouse((h) => (h.plot ? { ...h, plot: { ...h.plot, pts: h.plot.pts.filter((_, i) => i !== hi) } } : h));
            else if (hi < 0) {
              const si = hitPlotSide(raw);
              const q = roundPlot(raw);
              if (si >= 0) st().applyHouse((h) => (h.plot ? { ...h, plot: { ...h.plot, pts: [...h.plot.pts.slice(0, si + 1), q, ...h.plot.pts.slice(si + 1)] } } : h));
            }
            return;
          }
          if (tool !== 'select') return;
          // Dubbelklick på en vägg bryter den, på en brytpunkt tar bort den
          const raw = toWorld(e.clientX, e.clientY);
          const node = hitNode(floor, raw, px(8));
          if (node) {
            if (isBreak(floor, node)) st().apply((f) => removeBreak(f, node));
            return;
          }
          const wall = hitWall(floor, raw, px(3));
          if (!wall) return;
          st().apply((f) => breakWall(f, wall.id, raw) ?? f);
          st().setSelection(null);
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <defs>
          {floorMats.map(({ id, m, rot }) => (
            <pattern
              key={id}
              id={id}
              patternUnits="userSpaceOnUse"
              width={m.tile}
              height={m.tile}
              patternTransform={rot ? `rotate(${rot})` : undefined}
            >
              <image href={materialUrl(m)} width={m.tile} height={m.tile} preserveAspectRatio="none" />
            </pattern>
          ))}
          {/* Betongvägg: grått med snedstreck, som på en arkitektritning */}
          <pattern id="betongHatch" patternUnits="userSpaceOnUse" width={120} height={120} patternTransform="rotate(45)">
            <rect width={120} height={120} fill="#8d8a84" />
            <line x1={0} y1={0} x2={0} y2={120} stroke="#5d5a55" strokeWidth={22} />
          </pattern>
          <pattern
            id="gridMinor"
            width={gridMinor * view.scale}
            height={gridMinor * view.scale}
            x={view.ox}
            y={view.oy}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${gridMinor * view.scale} 0 L 0 0 0 ${gridMinor * view.scale}`}
              fill="none"
              stroke="#e4dfd4"
              strokeWidth={1}
            />
          </pattern>
          <pattern
            id="gridMajor"
            width={gridMajor * view.scale}
            height={gridMajor * view.scale}
            x={view.ox}
            y={view.oy}
            patternUnits="userSpaceOnUse"
          >
            <rect width={gridMajor * view.scale} height={gridMajor * view.scale} fill="url(#gridMinor)" />
            <path
              d={`M ${gridMajor * view.scale} 0 L 0 0 0 ${gridMajor * view.scale}`}
              fill="none"
              stroke="#d3ccbe"
              strokeWidth={1}
            />
          </pattern>
        </defs>
        <rect width={viewport.w} height={viewport.h} fill={BG} />
        <rect width={viewport.w} height={viewport.h} fill="url(#gridMajor)" />

        <g transform={`translate(${view.ox} ${view.oy}) scale(${view.scale})`}>
          {/* Underlägget: bilden att rita ovanpå (allra underst) */}
          {floor.underlay && !floor.underlay.hidden && !floor.underlay.onTop && <UnderlayImage u={floor.underlay} />}
          {/* Tomtgränsen (under allt annat) */}
          {plot && <PlotLayer pts={plot} info={plotInfo} px={px} edit={tool === 'tomt'} dims={tool === 'tomt' || tool === 'uppfart'} prick={prickPolys(house)} />}
          {tool === 'tomt' && !plot && plotPts.length > 0 && <PlotDraft pts={plotPts} hover={hover ? roundPlot(hover.raw) : null} px={px} />}
          {/* Uppfart och hårdgjorda ytor (under rummen) */}
          {pavingSorted(floor.paving).map((pv) => {
            const sel = (selection?.kind === 'paving' && selection.id === pv.id) || inMulti('paving', pv.id);
            const s = pavingShape(pv);
            return (
              <g key={pv.id}>
                <path d={pavingSvgPath(s)} fillRule="evenodd" fill={pavingMat(pv.mat).color} stroke={sel ? '#2f6fde' : 'none'} strokeWidth={px(2.5)} />
                {s.holes.map((h, i) => (
                  <polygon key={i} points={polyPts(h)} fill={ISLAND_COLOR} />
                ))}
                {pv.edge !== false &&
                  s.edges.map((l, i) => <polyline key={'e' + i} points={polyPts(l)} fill="none" stroke={EDGE_COLOR} strokeWidth={Math.max(100, px(1.5))} strokeLinejoin="round" />)}
                {sel && s.path && <polyline points={polyPts(s.path)} fill="none" stroke="#2f6fde" strokeWidth={px(1)} strokeDasharray={`${px(6)} ${px(4)}`} />}
                {sel &&
                  pv.pts.map((q, i) => <circle key={'h' + i} cx={q.x} cy={q.y} r={px(6)} fill="#fff" stroke="#2f6fde" strokeWidth={px(2)} />)}
              </g>
            );
          })}
          {tool === 'uppfart' && groundLevel && previewEnd && (pavingKind === 'vag' ? pavePts.length > 0 : pavePts.length === 1) && (() => {
            const a = pavePts[0];
            const pv =
              pavingKind === 'vag'
                ? { id: '', kind: 'vag' as const, mat: pavingMatSel, pts: [...pavePts, previewEnd], width: pavingNew(pavingMatSel).width }
                : pavingKind === 'rondell'
                  ? { id: '', kind: 'rondell' as const, mat: pavingMatSel, pts: [a], r: Math.max(isHard(pavingMatSel) ? 2500 : 300, dist(a, previewEnd)), island: isHard(pavingMatSel) ? Math.min(PAVING_DEFAULT.island, dist(a, previewEnd) - 2500) : 0 }
                  : { id: '', kind: 'yta' as const, mat: pavingMatSel, pts: [a, previewEnd], r: isHard(pavingMatSel) ? PAVING_DEFAULT.corner : 500 };
            return (
              <path d={pavingSvgPath(pavingShape(pv))} fillRule="evenodd" fill={pavingMat(pavingMatSel).color} fillOpacity={0.7} stroke="#2f6fde" strokeWidth={px(1.5)} strokeDasharray={`${px(6)} ${px(4)}`} />
            );
          })()}

          {/* Egna grunder (under rummen) */}
          {lowestFloor &&
            (floor.foundations ?? []).map((f) => {
              const sel = (selection?.kind === 'foundation' && selection.id === f.id) || inMulti('foundation', f.id);
              const info = foundationInfo(f.kind);
              const poly = foundationPoly(f);
              return (
                <g key={f.id}>
                  <polygon
                    points={polyPts(poly)}
                    fill={f.kind === 'plintar' ? 'none' : info.color}
                    stroke={sel ? '#2f6fde' : '#8b867c'}
                    strokeWidth={px(sel ? 2.5 : 1.2)}
                    strokeDasharray={`${px(6)} ${px(4)}`}
                  />
                </g>
              );
            })}
          {tool === 'grund' && grundStart && previewEnd && (
            <rect
              x={Math.min(grundStart.x, previewEnd.x)}
              y={Math.min(grundStart.y, previewEnd.y)}
              width={Math.abs(previewEnd.x - grundStart.x)}
              height={Math.abs(previewEnd.y - grundStart.y)}
              fill={foundationInfo(foundationKind).color}
              fillOpacity={0.7}
              stroke="#2f6fde"
              strokeWidth={px(1.5)}
              strokeDasharray={`${px(6)} ${px(4)}`}
            />
          )}

          {/* Rum */}
          {rooms.map((r) =>
            r.type === 'luftrum' ? (
              <VoidSymbol key={r.key} poly={r.inner} px={px} />
            ) : (
              <polygon
                key={r.key}
                points={r.inner.map((p) => `${p.x},${p.y}`).join(' ')}
                fill={r.tag?.floorMat && getMaterial(house, r.tag.floorMat) ? `url(#${patternId(r.tag.floorMat, r.tag.floorRot)})` : roomTypeInfo(r.type).color}
              />
            ),
          )}

          {/* Plintar syns ovanpå rummen (t.ex. under en carport) */}
          {lowestFloor &&
            (floor.foundations ?? [])
              .filter((f) => f.kind === 'plintar')
              .flatMap((f) => plintPoints(f).map((p, i) => <rect key={f.id + '-' + i} x={p.x - 150} y={p.y - 150} width={300} height={300} fill="#c9c6bf" fillOpacity={0.8} stroke="#8b867c" strokeWidth={px(1)} />))}

          {/* Våningen under/ovanför som stöd (ovanpå rummen, under väggarna) */}
          {ghostPolys.map((poly, i) => (
            <polygon
              key={`g-${i}`}
              points={polyPts(poly)}
              fill="#7d8794"
              fillOpacity={0.22}
              stroke="#7d8794"
              strokeOpacity={0.6}
              strokeWidth={px(1)}
              strokeDasharray={`${px(5)} ${px(3)}`}
            />
          ))}

          {/* Zongränser: streckade linjer (ingen vägg) */}
          {(floor.zones ?? []).map((z) => {
            const sel = (selection?.kind === 'zone' && selection.id === z.id) || inMulti('zone', z.id);
            return (
              <g key={z.id}>
                <line x1={z.a.x} y1={z.a.y} x2={z.b.x} y2={z.b.y} stroke="#ffffff" strokeOpacity={0.8} strokeWidth={px(sel ? 6 : 4)} />
                <line
                  x1={z.a.x}
                  y1={z.a.y}
                  x2={z.b.x}
                  y2={z.b.y}
                  stroke={sel ? '#2f6fde' : '#6b7480'}
                  strokeWidth={px(sel ? 2.5 : 1.5)}
                  strokeDasharray={`${px(8)} ${px(5)}`}
                />
              </g>
            );
          })}
          {tool === 'zon' && zoneStart && previewEnd && (
            <line
              x1={zoneStart.x}
              y1={zoneStart.y}
              x2={previewEnd.x}
              y2={previewEnd.y}
              stroke="#2f6fde"
              strokeWidth={px(2)}
              strokeDasharray={`${px(8)} ${px(5)}`}
            />
          )}

          {/* Väggar: kontur och fyllning */}
          {/* Först kontur på alla, sedan fyllning ovanpå – då syns bara ytterkonturen, inte skarvarna */}
          {wallsSorted.map((w) => {
            const poly = wallPolys.get(w.id);
            return poly ? (
              <polygon
                key={`o-${w.id}`}
                points={polyPts(poly)}
                fill="#22272e"
                stroke="#22272e"
                strokeWidth={px(2)}
                strokeLinejoin="round"
              />
            ) : null;
          })}
          {wallsSorted.map((w) => {
            const poly = wallPolys.get(w.id);
            return poly ? (
              <polygon
                key={`f-${w.id}`}
                points={polyPts(poly)}
                fill={isConcrete(w) ? 'url(#betongHatch)' : w.kind === 'yttervagg' ? '#59616c' : w.kind === 'kallvagg' ? '#8f969f' : w.kind === 'racke' || w.kind === 'oppen' ? '#ffffff' : '#a7adb5'}
              />
            ) : null;
          })}

          {/* Öppningar */}
          {floor.openings.map((o) => {
            const w = floor.walls.find((x) => x.id === o.wallId);
            return w ? (
              <OpeningSymbol key={o.id} o={o} w={shiftedWall(floor, w)} px={px} selected={selOpening?.id === o.id} bg={BG} />
            ) : null;
          })}

          {/* Automatiska öppningar där en trappa från våningen under kommer upp genom en vägg eller ett räcke */}
          {withStairOpenings(house, floor).openings.filter(isAutoOpening).map((o) => {
            const w = floor.walls.find((x) => x.id === o.wallId);
            return w ? (
              <g key={o.id} pointerEvents="none">
                <title>{isStairPass(o) ? 'Öppning där trappan kommer upp (automatisk)' : 'Högt fönster från våningen under som fortsätter här (ändras på våningen under)'}</title>
                <OpeningSymbol o={o} w={shiftedWall(floor, w)} px={px} selected={false} bg={BG} />
              </g>
            ) : null;
          })}
          {/* Öppet schakt längs ett högt fönster från våningen under */}
          {windowVoids(house, below).map((v, i) => (
            <g key={`void${i}`} pointerEvents="none">
              <polygon points={v.map((p) => `${p.x},${p.y}`).join(' ')} fill="#ffffff" stroke="#6b7280" strokeWidth={px(1.2)} strokeDasharray={`${px(5)} ${px(4)}`} />
              <line x1={v[0].x} y1={v[0].y} x2={v[2].x} y2={v[2].y} stroke="#9aa1ab" strokeWidth={px(1)} strokeDasharray={`${px(5)} ${px(4)}`} />
              <line x1={v[1].x} y1={v[1].y} x2={v[3].x} y2={v[3].y} stroke="#9aa1ab" strokeWidth={px(1)} strokeDasharray={`${px(5)} ${px(4)}`} />
              <title>Öppet schakt ner till våningen under, längs det höga fönstret – räcke minst 1,1 m</title>
            </g>
          ))}
          {/* Skorstenar från eldstäder på våningarna under */}
          {chimneysThrough(house, floor).map((c) => {
            const o = chimneyOutline(c);
            const [a, b] = [o[0], o[Math.floor(o.length / 2)]];
            return (
              <g key={`ch-${c.f.id}`} pointerEvents="none">
                <polygon points={o.map((p) => `${p.x},${p.y}`).join(' ')} fill="#d9d4cc" stroke="#55524d" strokeWidth={px(1.4)} />
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#55524d" strokeWidth={px(1)} />
                <title>Skorsten från eldstaden på {c.floor.name} (flyttas med eldstaden)</title>
              </g>
            );
          })}
          {/* Trapphål (trappan står på våningen under) */}
          {stairsBelow.map((s) => (
            <StairSymbol key={`h-${s.id}`} s={s} f2f={below ? floorToFloor(below) : f2f} px={px} mode="hole" />
          ))}
          {/* Trappor upp */}
          {(floor.stairs ?? []).map((s) => (
            <StairSymbol key={s.id} s={s} f2f={f2f} px={px} mode={hasAbove ? 'up' : 'noFloor'} selected={selStairId === s.id || inMulti('stair', s.id)} />
          ))}
          {/* Startpunkt för gå-läget */}
          {(() => {
            const s = startOn(house, floor);
            if (!s) return null;
            const r = px(11);
            const d = { x: Math.cos(s.yaw), y: Math.sin(s.yaw) };
            const n = { x: -d.y, y: d.x };
            const tip = { x: s.p.x + d.x * r * 2.1, y: s.p.y + d.y * r * 2.1 };
            const b1 = { x: s.p.x + d.x * r * 1.1 + n.x * r * 0.7, y: s.p.y + d.y * r * 1.1 + n.y * r * 0.7 };
            const b2 = { x: s.p.x + d.x * r * 1.1 - n.x * r * 0.7, y: s.p.y + d.y * r * 1.1 - n.y * r * 0.7 };
            return (
              <g pointerEvents="none">
                <title>Startpunkt för gå-läget</title>
                <polygon points={`${tip.x},${tip.y} ${b1.x},${b1.y} ${b2.x},${b2.y}`} fill="#2f7d4f" />
                <circle cx={s.p.x} cy={s.p.y} r={r} fill="#2f7d4f" stroke="#fff" strokeWidth={px(2)} />
                <text x={s.p.x} y={s.p.y + px(4)} textAnchor="middle" fontSize={px(11)} fill="#fff" fontWeight={700}>
                  S
                </text>
              </g>
            );
          })()}
          {/* Teknik */}
          {equip.map((e) => {
            const sel = selection?.kind === 'equip' && selection.key === e.key;
            const warn = sel && equipCheck(house, equipAll, e).warnings.length > 0;
            const meta = equipInfo(e.key);
            const fs = Math.min(px(11), Math.min(e.w, Math.max(e.d, 260)) * 0.45);
            return (
              <g key={e.key}>
                {sel && meta.clear > 0 && (
                  <polygon points={polyPts(clearCorners(e))} fill={warn ? '#d9534f' : '#3b9a5a'} fillOpacity={0.15} stroke={warn ? '#c0392b' : '#3b9a5a'} strokeWidth={px(1.2)} strokeDasharray={`${px(5)} ${px(3)}`} />
                )}
                {e.round ? (
                  <circle cx={e.c.x} cy={e.c.y} r={e.w / 2} fill={e.color} stroke={sel ? '#2f6fde' : '#4a4f57'} strokeWidth={px(sel ? 2.5 : 1.2)} />
                ) : (
                  <polygon points={polyPts(equipCorners(e))} fill={e.color} stroke={sel ? '#2f6fde' : '#4a4f57'} strokeWidth={px(sel ? 2.5 : 1.2)} />
                )}
                {/* Framsidan */}
                {!e.round && <polyline points={polyPts(equipCorners(e).slice(2))} fill="none" stroke={sel ? '#2f6fde' : '#4a4f57'} strokeWidth={px(sel ? 3.5 : 2.2)} />}
                <text x={e.c.x} y={e.c.y + fs * 0.35} textAnchor="middle" fontSize={fs} fontWeight={700} fill="#33383f" style={{ pointerEvents: 'none' }}>
                  {meta.short}
                </text>
              </g>
            );
          })}
          {/* Möbler */}
          {(floor.furniture ?? []).map((fu) => (
            <FurnitureSymbol key={fu.id} f={fu} px={px} selected={selFurnId === fu.id || inMulti('furniture', fu.id)} />
          ))}
          {/* Vridhandtag för markerad möbel */}
          {tool === 'select' && selFurnId && (() => {
            const fu = floor.furniture?.find((x) => x.id === selFurnId);
            if (!fu) return null;
            const edge = toPlan(fu, { x: 0, y: -fu.d / 2 });
            const h = furnHandle(fu, px(22));
            return (
              <g style={{ cursor: 'grab' }}>
                {fu.type === 'wc' && <WcTurn floor={floor} wc={fu} px={px} />}
                {furnHint && <FurnLabel p={furnHint.p} label={furnHint.label} px={px} />}
                <line x1={edge.x} y1={edge.y} x2={h.x} y2={h.y} stroke="#2f6fde" strokeWidth={px(1.5)} />
                <circle cx={h.x} cy={h.y} r={px(6)} fill="#fff" stroke="#2f6fde" strokeWidth={px(2)}>
                  <title>Dra för att vrida (15°-steg, Shift = fritt)</title>
                </circle>
              </g>
            );
          })()}
          {tool === 'furniture' && placeType && hover && (() => {
            const def = furnDef(placeType)!;
            const pl = placeFurniture(placeType, hover.raw, placeRot, false, def);
            const ghost = { id: 'preview', type: placeType, center: pl.center, rotation: pl.rotation, w: def.w, d: def.d, h: def.h, color: def.color };
            return (
              <>
                <FurnitureSymbol f={ghost} px={px} ghost />
                {placeType === 'wc' && <WcTurn floor={floor} wc={ghost} px={px} />}
                {pl.label && <FurnLabel p={pl.center} label={pl.label} px={px} />}
              </>
            );
          })()}
          {tool === 'stair' && hover && (
            <g opacity={0.5}>
              <StairSymbol
                s={{ id: 'preview', center: { x: Math.round(hover.snap.p.x / 50) * 50, y: Math.round(hover.snap.p.y / 50) * 50 }, width: 1000, length: 3900, rotation: 0 }}
                f2f={f2f}
                px={px}
                mode="up"
              />
            </g>
          )}

          {/* Markerat rum */}
          {selRoom && (
            <polygon
              points={selRoom.inner.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="#2f6fde"
              fillOpacity={0.08}
              stroke="#2f6fde"
              strokeWidth={px(3)}
              strokeDasharray={`${px(8)} ${px(5)}`}
            />
          )}

          {/* Flera markerade: väggarna och en streckad ram runt allt */}
          {multi &&
            floor.walls
              .filter((w) => inMulti('wall', w.id))
              .map((w) => <line key={`mw${w.id}`} x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y} stroke="#2f6fde" strokeOpacity={0.45} strokeWidth={w.thickness + px(6)} />)}
          {multiBox && (
            <rect
              x={multiBox.x0 - px(8)}
              y={multiBox.y0 - px(8)}
              width={multiBox.x1 - multiBox.x0 + px(16)}
              height={multiBox.y1 - multiBox.y0 + px(16)}
              fill="none"
              stroke="#2f6fde"
              strokeWidth={px(1.2)}
              strokeDasharray={`${px(6)} ${px(4)}`}
              pointerEvents="none"
            />
          )}
          {box && (
            <rect
              x={Math.min(box.a.x, box.b.x)}
              y={Math.min(box.a.y, box.b.y)}
              width={Math.abs(box.b.x - box.a.x)}
              height={Math.abs(box.b.y - box.a.y)}
              fill="#2f6fde"
              fillOpacity={0.08}
              stroke="#2f6fde"
              strokeWidth={px(1)}
              pointerEvents="none"
            />
          )}

          {/* Markerad vägg */}
          {selWall && (
            <line
              x1={selWall.a.x}
              y1={selWall.a.y}
              x2={selWall.b.x}
              y2={selWall.b.y}
              stroke="#2f6fde"
              strokeOpacity={0.45}
              strokeWidth={selWall.thickness + px(6)}
            />
          )}

          {/* Underlägg ovanpå ritningen: mörka linjer syns, vitt blir genomskinligt */}
          {floor.underlay && !floor.underlay.hidden && floor.underlay.onTop && <UnderlayImage u={floor.underlay} />}

          {/* Mått (måttbandet) – ligger kvar tills de tas bort */}
          {(floor.measures ?? []).map((m) => (
            <MeasureSymbol key={m.id} a={m.a} b={m.b} px={px} selected={selection?.kind === 'measure' && selection.id === m.id} />
          ))}
          {/* Balkonger: våningens egna, och streckat de som sitter ovanför */}
          {balcsOver.map((x) => (
            <BalconySymbol key={x.b.id} x={x} px={px} over />
          ))}
          {balcs.map((x) => (
            <BalconySymbol key={x.b.id} x={x} px={px} selected={selection?.kind === 'balcony' && selection.id === x.b.id} />
          ))}
          {tool === 'balkong' && floor.level > 0 && hover && !drag.current && !hitBalc(hover.raw) && (() => {
            const spot = balconySpot(floor, hover.raw, balcSize.width);
            const x = spot && tryBalcony(house, floor, { id: '', ...balcSize, ...spot });
            return x ? <BalconySymbol x={x} px={px} draft /> : null;
          })()}
          {/* Takfönster (streckade, de sitter ovanför) */}
          {roofWins.map((w) => (
            <RoofWinSymbol key={w.rw.id} w={w} px={px} selected={selection?.kind === 'roofwin' && selection.id === w.rw.id} />
          ))}
          {/* Solceller: takfallen uppifrån och panelerna, bara när verktyget är valt */}
          {solarRoofs.map((p, i) => (
            <polygon key={`sr${i}`} points={p.pts.map((q) => `${q.x},${q.y}`).join(' ')} fill="#c9b9a6" fillOpacity={0.45} stroke="#7a6a58" strokeWidth={px(1)} pointerEvents="none" />
          ))}
          {solar.map((g) => (
            <SolarSymbol key={g.f.id} g={g} px={px} selected={selection?.kind === 'solar' && selection.id === g.f.id} />
          ))}
          {tool === 'takfonster' && hover && !drag.current && !hitRoofWin(hover.raw) && (
            <RoofWinSymbol w={tryRoofWindow(house, floor, { id: '', at: hover.raw, width: roofWinSize.width, length: roofWinSize.length })} px={px} draft />
          )}
          {/* Egna texter och pilar */}
          {(floor.texts ?? []).map((t) => (
            <TextSymbol key={t.id} t={t} px={px} selected={selection?.kind === 'text' && selection.id === t.id} />
          ))}
          {textNew && dist(textNew.a, textNew.b) > px(12) && <TextSymbol t={{ id: '', at: textNew.b, text: '', arrow: textNew.a }} px={px} draft />}
          {textDraft && <TextSymbol t={{ id: '', at: textDraft.at, text: textDraft.text ?? '', size: textDraft.size, arrow: textDraft.arrow }} px={px} draft />}
          {tool === 'matt' && measureStart && measureHover && <MeasureSymbol a={measureStart} b={measureHover.p} px={px} live />}
          {tool === 'matt' && measureHover && (
            <circle
              cx={measureHover.p.x}
              cy={measureHover.p.y}
              r={px(measureHover.kind === 'free' ? 3 : 5)}
              fill={measureHover.kind === 'free' ? '#d35400' : 'none'}
              stroke="#d35400"
              strokeWidth={px(1.6)}
              pointerEvents="none"
            />
          )}

          {/* Förhandsvisning */}
          {tool === 'wall' && chain && previewEnd && (
            <line
              x1={chain.last.x}
              y1={chain.last.y}
              x2={previewEnd.x}
              y2={previewEnd.y}
              stroke="#2f6fde"
              strokeOpacity={0.5}
              strokeWidth={WALL_PRESETS[wallKind].thickness}
              strokeLinecap="square"
            />
          )}
          {tool === 'grund' && grundStart && previewEnd && (
          <>
            <MeasureLabel a={grundStart} b={{ x: previewEnd.x, y: grundStart.y }} toScreen={toScreen} />
            <MeasureLabel a={{ x: previewEnd.x, y: grundStart.y }} b={previewEnd} toScreen={toScreen} />
          </>
        )}
        {tool === 'rect' && rectStart && previewEnd && (
            <rect
              x={Math.min(rectStart.x, previewEnd.x)}
              y={Math.min(rectStart.y, previewEnd.y)}
              width={Math.abs(previewEnd.x - rectStart.x)}
              height={Math.abs(previewEnd.y - rectStart.y)}
              fill="#2f6fde"
              fillOpacity={0.08}
              stroke="#2f6fde"
              strokeOpacity={0.5}
              strokeWidth={WALL_PRESETS[wallKind].thickness}
            />
          )}
          {placement && (
            <g opacity={0.75}>
              <OpeningSymbol
                o={{
                  id: 'preview',
                  wallId: placement.wall.id,
                  kind: placeKind,
                  model: paste?.model,
                  leaves: (paste ?? pardorr)?.leaves,
                  offset: placement.offset,
                  width: placement.width,
                  height: 0,
                  sill: 0,
                  swing: placement.swing,
                  hingeAtStart: placement.hingeAtStart,
                }}
                w={placement.wall}
                px={px}
                selected={false}
                bg={placement.valid ? '#dbe7fb' : '#f7d4d0'}
                color={placement.valid ? '#2f6fde' : '#c0392b'}
              />
            </g>
          )}

          {/* Väggen på våningen under som den dragna väggen fastnat mot */}
          {wallGuide && (
            <line
              x1={wallGuide.a.x}
              y1={wallGuide.a.y}
              x2={wallGuide.b.x}
              y2={wallGuide.b.y}
              stroke="#16a085"
              strokeOpacity={0.8}
              strokeWidth={px(4)}
              strokeDasharray={`${px(8)} ${px(5)}`}
            />
          )}

          {/* Hjälplinjer */}
          {(tool === 'wall' || tool === 'rect' || drag.current?.kind === 'node') && hover?.snap.guides.map((g, i) => (
            <line
              key={i}
              x1={g.a.x}
              y1={g.a.y}
              x2={g.b.x}
              y2={g.b.y}
              stroke="#e0782f"
              strokeWidth={px(1)}
              strokeDasharray={`${px(4)} ${px(4)}`}
            />
          ))}
        </g>

        {/* Etiketter i skärmkoordinater */}
        <WallLabels floor={floor} toScreen={toScreen} scale={view.scale} />
        {showDims && <OuterDims floor={withStairOpenings(house, floor)} rooms={rooms} toScreen={toScreen} scale={view.scale} />}
        {rooms.map((r) => {
          const s = toScreen(r.label);
          return (
            <g key={`l-${r.key}`} className="room-label" transform={`translate(${s.x} ${s.y})`}>
              <text y={-2} textAnchor="middle" className="room-name">
                {r.name}
              </text>
              <text y={14} textAnchor="middle" className="room-area">
                {formatArea(r.area)}
              </text>
            </g>
          );
        })}

        {/* Mått på förhandsvisning */}
        {tool === 'wall' && chain && previewEnd && (
          <MeasureLabel a={chain.last} b={previewEnd} toScreen={toScreen} text={typed ? `${typed} m` : undefined} />
        )}
        {tool === 'grund' && grundStart && previewEnd && (
          <>
            <MeasureLabel a={grundStart} b={{ x: previewEnd.x, y: grundStart.y }} toScreen={toScreen} />
            <MeasureLabel a={{ x: previewEnd.x, y: grundStart.y }} b={previewEnd} toScreen={toScreen} />
          </>
        )}
        {tool === 'rect' && rectStart && previewEnd && (
          <>
            <MeasureLabel a={rectStart} b={{ x: previewEnd.x, y: rectStart.y }} toScreen={toScreen} />
            <MeasureLabel a={{ x: previewEnd.x, y: rectStart.y }} b={previewEnd} toScreen={toScreen} />
          </>
        )}

        {/* Snäppmarkör */}
        {hover && tool !== 'select' && tool !== 'solceller' && tool !== 'takfonster' && tool !== 'balkong' && tool !== 'door' && tool !== 'window' && tool !== 'furniture' && (
          <SnapMarker s={toScreen(hover.snap.p)} kind={hover.snap.kind} />
        )}
        {tool === 'select' &&
          (floor.breaks ?? []).map((b, i) => {
            const s = toScreen(b);
            return <circle key={`brk${i}`} className="break-pt" cx={s.x} cy={s.y} r={5} />;
          })}
        {hoverNode && tool === 'select' && <SnapMarker s={toScreen(hoverNode)} kind="endpoint" />}
        {/* Handtag på markerad zongräns */}
        {selection?.kind === 'zone' &&
          (() => {
            const z = floor.zones?.find((x) => x.id === selection.id);
            if (!z) return null;
            return [z.a, z.b].map((p, i) => {
              const s = toScreen(p);
              return <circle key={`zh${i}`} cx={s.x} cy={s.y} r={6} fill="#fff" stroke="#2f6fde" strokeWidth={2} />;
            });
          })()}
        {tool === 'zon' && zoneStart && previewEnd && <MeasureLabel a={zoneStart} b={previewEnd} toScreen={toScreen} />}
        {tool === 'el' && (
          <g className="el-layer">
            {elPoints.map((p) => {
              const dr = elDrag?.key === p.key ? elDrag : null;
              return (
                <ElSymbol
                  key={p.key}
                  kind={p.kind}
                  s={toScreen(dr ? dr.at : p.at)}
                  n={dr ? dr.n : p.n}
                  selected={selection?.kind === 'el' && selection.key === p.key}
                  user={p.source === 'user'}
                  special={!!p.ded || !!p.out}
                />
              );
            })}
            {placeEl &&
              hover &&
              (() => {
                const sn = snapElPoint(floor, hover.raw, placeEl, px(25));
                return sn ? <ElSymbol kind={placeEl} s={toScreen(sn.at)} n={sn.n} ghost /> : null;
              })()}
          </g>
        )}
        {(dragJoint ?? placement?.joint) && <SnapMarker s={toScreen((dragJoint ?? placement?.joint)!)} kind="align" />}
        {planIssues && <PlanCheckLayer issues={planIssues} floorId={floor.id} toScreen={toScreen} />}
        {underlayEdit?.mode === 'cal' && <CalibrateLayer a={underlayEdit.a} b={underlayEdit.b ?? (underlayEdit.a ? calHover : null)} toScreen={toScreen} live={!underlayEdit.b} />}
        {(showNotes || tool === 'lapp') && (
          <g className="notes-layer" pointerEvents="none">
            {(floor.notes ?? []).map((n, i) => (
              <NotePin key={n.id} n={n} num={i + 1} s={toScreen(n.at)} selected={selection?.kind === 'note' && selection.id === n.id} />
            ))}
            {noteDraft && <NotePin n={{ id: '', at: noteDraft, text: 'Skriv i panelen →', time: 0 }} num={(floor.notes?.length ?? 0) + 1} s={toScreen(noteDraft)} draft />}
          </g>
        )}
      </svg>

      <button className={`dims-toggle${showDims ? ' active' : ''}`} onClick={toggleDims} title="Visa eller dölj måttkedjorna utanför huset (hörn, öppningar och totalmått, i mm)">
        Måttkedjor
      </button>
      <div
        className="compass"
        title={`Norr – ändras under "Var är norr?" i panelen till höger (${northDeg(house)}°)`}
      >
        <svg viewBox="-22 -22 44 44" width={48} height={48}>
          <circle r={20} fill="rgba(255,255,255,0.9)" stroke="#9aa1aa" strokeWidth={1} />
          <g transform={`rotate(${northDeg(house)})`}>
            <polygon points="0,-9 4,8 0,5 -4,8" fill="#2b3036" />
            <text y={-11} textAnchor="middle" fontSize={9} fontWeight={700} fill="#2b3036">
              N
            </text>
          </g>
        </svg>
      </div>

      {floor.walls.length === 0 && tool === 'select' && (
        <div className="empty-hint">
          <h2>Börja rita ert hus</h2>
          <p>
            Välj <b>Rum</b> (R) och klicka i två hörn för att rita ett rektangulärt rum, eller <b>Vägg</b> (W) för att
            rita vägg för vägg.
          </p>
          <p>Scrolla för att zooma, dra med mellanknappen (eller håll mellanslag) för att flytta vyn.</p>
        </div>
      )}

      <div className="statusbar">
        <span className="hint">{hint}</span>
        {typed && <span className="typed">Längd: {typed} m ⏎</span>}
        <span className="coords">
          {hover ? `x ${formatM(hover.snap.p.x)}  y ${formatM(hover.snap.p.y)}` : ''} · {floor.name} · {house.name}
        </span>
      </div>
    </div>
  );
}

/** Elsymboler i ritningen (skärmkoordinater) */
function ElSymbol({ kind, s, n, selected, user, special, ghost }: { kind: ElPoint['kind']; s: Point; n: Point; selected?: boolean; user?: boolean; special?: boolean; ghost?: boolean }) {
  const cls = `el-sym${selected ? ' selected' : ''}${user ? ' user' : ''}${special ? ' special' : ''}${ghost ? ' ghost' : ''}`;
  // Linjen pekar mot väggen (bort från rummet)
  const w = { x: -n.x * 9, y: -n.y * 9 };
  if (kind === 'lampa')
    return (
      <g className={cls} transform={`translate(${s.x} ${s.y})`}>
        <circle r={7} />
        <line x1={-5} y1={-5} x2={5} y2={5} />
        <line x1={-5} y1={5} x2={5} y2={-5} />
      </g>
    );
  if (kind === 'brytare')
    return (
      <g className={cls} transform={`translate(${s.x} ${s.y})`}>
        <line x1={0} y1={0} x2={w.x} y2={w.y} />
        <circle r={4.5} />
        <line x1={-3} y1={3} x2={7} y2={-7} />
      </g>
    );
  return (
    <g className={cls} transform={`translate(${s.x} ${s.y})`}>
      <line x1={0} y1={0} x2={w.x} y2={w.y} />
      <circle r={5.5} />
      <line x1={-4} y1={0} x2={4} y2={0} />
    </g>
  );
}

const patternId = (matId: string, rot?: number) => `mat-${matId}-${Math.round(rot ?? 0)}`;

const polyPts = (poly: Point[]) => poly.map((p) => `${p.x},${p.y}`).join(' ');

function activeFloorOf(h: { floors: Floor[] } | null): Floor {
  const s = useStore.getState();
  const house = h ?? s.house;
  return house.floors.find((f) => f.id === s.floorId) ?? house.floors[0];
}

function OpeningSymbol({
  o,
  w,
  px,
  selected,
  bg,
  color = '#22272e',
}: {
  o: Opening;
  w: Wall;
  px: (n: number) => number;
  selected: boolean;
  bg: string;
  color?: string;
}) {
  const u = wallDir(w);
  const n = leftNormal(u);
  const c = add(w.a, mul(u, o.offset));
  const hw = o.width / 2;
  const ht = w.thickness / 2;
  const corner = (su: number, sn: number) => add(c, add(mul(u, su * hw), mul(n, sn * ht)));
  const gap = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  const gapPts = gap.map((p) => `${p.x},${p.y}`).join(' ');
  const stroke = selected ? '#2f6fde' : color;
  const sw = px(selected ? 2.5 : 1.5);

  if (o.kind === 'fonster') {
    const l1a = add(c, mul(u, -hw));
    const l1b = add(c, mul(u, hw));
    return (
      <g>
        <polygon points={gapPts} fill={bg} stroke={stroke} strokeWidth={sw} />
        <line x1={l1a.x} y1={l1a.y} x2={l1b.x} y2={l1b.y} stroke={stroke} strokeWidth={sw} />
        <line
          x1={add(l1a, mul(n, ht / 3)).x}
          y1={add(l1a, mul(n, ht / 3)).y}
          x2={add(l1b, mul(n, ht / 3)).x}
          y2={add(l1b, mul(n, ht / 3)).y}
          stroke={stroke}
          strokeWidth={px(1)}
        />
      </g>
    );
  }

  if (o.kind === 'oppning' || o.kind === 'garageport') {
    // Öppning: bara ett hål med smygar. Garageport: dessutom porten som en streckad linje mitt i väggen
    return (
      <g>
        <polygon points={gapPts} fill={bg} stroke="none" />
        <line x1={corner(-1, -1).x} y1={corner(-1, -1).y} x2={corner(-1, 1).x} y2={corner(-1, 1).y} stroke={color} strokeWidth={px(1.5)} />
        <line x1={corner(1, -1).x} y1={corner(1, -1).y} x2={corner(1, 1).x} y2={corner(1, 1).y} stroke={color} strokeWidth={px(1.5)} />
        {o.kind === 'garageport' && (
          <line x1={add(c, mul(u, -hw)).x} y1={add(c, mul(u, -hw)).y} x2={add(c, mul(u, hw)).x} y2={add(c, mul(u, hw)).y} stroke={stroke} strokeWidth={px(selected ? 3 : 2)} strokeDasharray={`${px(6)} ${px(3)}`} />
        )}
        {selected && <polygon points={gapPts} fill="none" stroke={stroke} strokeWidth={sw} />}
      </g>
    );
  }

  if (o.kind === 'skjutdorr') {
    // Skjutdörr: två förskjutna dörrblad i öppningen och en pil åt det håll dörren öppnas
    const dirSign = o.hingeAtStart ? -1 : 1;
    const side = o.model === 'vagghangd' ? o.swing * (ht + px(4)) : 0;
    const pa = (su: number, sn: number) => add(c, add(mul(u, su * hw), mul(n, sn)));
    const tip = pa(dirSign * 0.75, side + ht * 0.55);
    const tail = pa(dirSign * 0.15, side + ht * 0.55);
    const head1 = add(tip, add(mul(u, -dirSign * px(5)), mul(n, px(3))));
    const head2 = add(tip, add(mul(u, -dirSign * px(5)), mul(n, -px(3))));
    return (
      <g>
        <polygon points={gapPts} fill={bg} stroke="none" />
        <line x1={corner(-1, -1).x} y1={corner(-1, -1).y} x2={corner(-1, 1).x} y2={corner(-1, 1).y} stroke={color} strokeWidth={px(1.5)} />
        <line x1={corner(1, -1).x} y1={corner(1, -1).y} x2={corner(1, 1).x} y2={corner(1, 1).y} stroke={color} strokeWidth={px(1.5)} />
        {o.model === 'vagghangd' ? (
          <line x1={pa(-1.05, side).x} y1={pa(-1.05, side).y} x2={pa(1.05, side).x} y2={pa(1.05, side).y} stroke={stroke} strokeWidth={px(selected ? 4 : 3)} />
        ) : (
          <>
            <line x1={pa(-1, ht * 0.2).x} y1={pa(-1, ht * 0.2).y} x2={pa(0.08, ht * 0.2).x} y2={pa(0.08, ht * 0.2).y} stroke={stroke} strokeWidth={sw} />
            <line x1={pa(-0.08, -ht * 0.2).x} y1={pa(-0.08, -ht * 0.2).y} x2={pa(1, -ht * 0.2).x} y2={pa(1, -ht * 0.2).y} stroke={stroke} strokeWidth={sw} />
          </>
        )}
        <line x1={tail.x} y1={tail.y} x2={tip.x} y2={tip.y} stroke={stroke} strokeWidth={px(1)} />
        <polyline points={`${head1.x},${head1.y} ${tip.x},${tip.y} ${head2.x},${head2.y}`} fill="none" stroke={stroke} strokeWidth={px(1)} />
        {o.model === 'pocket' && (
          // Infälld: streckad linje i väggen där dörrbladet går in (kassetten)
          <line x1={pa(dirSign, 0).x} y1={pa(dirSign, 0).y} x2={pa(dirSign * 3, 0).x} y2={pa(dirSign * 3, 0).y} stroke={stroke} strokeWidth={sw} strokeDasharray={`${px(5)} ${px(3)}`} />
        )}
      </g>
    );
  }

  // Pardörr: två dörrblad från var sin karmsida, öppna 90°, med var sin båge in mot mitten
  if (o.leaves === 2) {
    const face = mul(n, o.swing * ht);
    const hr = o.width / 2;
    const leaf = (side: number) => {
      const H = add(add(c, mul(u, side * hw)), face);
      const C = add(c, face);
      const O = add(H, mul(n, o.swing * hr));
      const sweep = cross(sub(O, H), sub(C, H)) > 0 ? 1 : 0;
      return (
        <g key={side}>
          <line x1={H.x} y1={H.y} x2={O.x} y2={O.y} stroke={stroke} strokeWidth={px(selected ? 3 : 2)} />
          <path d={`M ${O.x} ${O.y} A ${hr} ${hr} 0 0 ${sweep} ${C.x} ${C.y}`} fill="none" stroke={stroke} strokeWidth={sw * 0.7} strokeDasharray={`${px(4)} ${px(3)}`} />
        </g>
      );
    };
    return (
      <g>
        <polygon points={gapPts} fill={bg} stroke="none" />
        <line x1={corner(-1, -1).x} y1={corner(-1, -1).y} x2={corner(-1, 1).x} y2={corner(-1, 1).y} stroke={color} strokeWidth={px(1.5)} />
        <line x1={corner(1, -1).x} y1={corner(1, -1).y} x2={corner(1, 1).x} y2={corner(1, 1).y} stroke={color} strokeWidth={px(1.5)} />
        {leaf(-1)}
        {leaf(1)}
        {selected && <polygon points={gapPts} fill="none" stroke={stroke} strokeWidth={sw} />}
      </g>
    );
  }

  // Dörr: dörrblad öppet 90° och en båge
  const hingeSide = o.hingeAtStart ? -1 : 1;
  const face = mul(n, o.swing * ht);
  const H = add(add(c, mul(u, hingeSide * hw)), face);
  const C = add(add(c, mul(u, -hingeSide * hw)), face);
  const O = add(H, mul(n, o.swing * o.width));
  const sweep = cross(sub(O, H), sub(C, H)) > 0 ? 1 : 0;
  return (
    <g>
      <polygon points={gapPts} fill={bg} stroke="none" />
      <line
        x1={corner(-1, -1).x}
        y1={corner(-1, -1).y}
        x2={corner(-1, 1).x}
        y2={corner(-1, 1).y}
        stroke={color}
        strokeWidth={px(1.5)}
      />
      <line
        x1={corner(1, -1).x}
        y1={corner(1, -1).y}
        x2={corner(1, 1).x}
        y2={corner(1, 1).y}
        stroke={color}
        strokeWidth={px(1.5)}
      />
      <line x1={H.x} y1={H.y} x2={O.x} y2={O.y} stroke={stroke} strokeWidth={px(selected ? 3 : 2)} />
      <path
        d={`M ${O.x} ${O.y} A ${o.width} ${o.width} 0 0 ${sweep} ${C.x} ${C.y}`}
        fill="none"
        stroke={stroke}
        strokeWidth={sw * 0.7}
        strokeDasharray={`${px(4)} ${px(3)}`}
      />
      {selected && <polygon points={gapPts} fill="none" stroke={stroke} strokeWidth={sw} />}
    </g>
  );
}

/** Måttkedjor utanför huset, som på en arkitektritning: hörn och öppningar, och totalmåttet längst ut */
function OuterDims({ floor, rooms, toScreen, scale }: { floor: Floor; rooms: Room[]; toScreen: (p: Point) => Point; scale: number }) {
  const sides = useMemo(() => outerDimSides(floor, rooms, wallPolygons(floor)), [floor, rooms]);
  const house = useStore((s) => s.house);
  if (scale < 0.015) return null;
  const clear = balconyPolys(house, floor);
  const out: React.ReactNode[] = [];
  sides.forEach((s, si) => {
    const push = dimPush(s, clear);
    const chains = s.xs.length > 2 ? [s.xs, [s.lo, s.hi]] : [[s.lo, s.hi]];
    chains.forEach((xs, ci) => {
      // Avstånd ut från husets kant i skärmpixlar
      const off = (ci === 0 && chains.length > 1 ? 44 : 70) / scale;
      const line = s.base + s.dir * (push + off);
      const pt = (along: number, across: number) => toScreen(s.horizontal ? { x: along, y: across } : { x: across, y: along });
      const a = pt(xs[0], line);
      const b = pt(xs[xs.length - 1], line);
      out.push(<line key={`l${si}-${ci}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />);
      xs.forEach((x, i) => {
        const p0 = pt(x, s.base + s.dir * (8 / scale));
        const p1 = pt(x, line + s.dir * (5 / scale));
        const m = pt(x, line);
        out.push(<line key={`t${si}-${ci}-${i}`} x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} className="ext" />);
        out.push(<line key={`k${si}-${ci}-${i}`} x1={m.x - 4} y1={m.y + (s.horizontal ? 4 : -4)} x2={m.x + 4} y2={m.y - (s.horizontal ? 4 : -4)} className="tick" />);
      });
      for (let i = 0; i + 1 < xs.length; i++) {
        const len = xs[i + 1] - xs[i];
        if (len * scale < 34) continue;
        const m = pt((xs[i] + xs[i + 1]) / 2, line);
        const tp = s.horizontal ? { x: m.x, y: m.y - 7 } : { x: m.x - 7, y: m.y };
        out.push(
          <text key={`x${si}-${ci}-${i}`} transform={`translate(${tp.x} ${tp.y}) rotate(${s.horizontal ? 0 : -90})`} textAnchor="middle">
            {Math.round(len)}
          </text>,
        );
      }
    });
  });
  return <g className="outer-dims">{out}</g>;
}

function WallLabels({
  floor,
  toScreen,
  scale,
}: {
  floor: Floor;
  toScreen: (p: Point) => Point;
  scale: number;
}) {
  if (scale < 0.02) return null;
  return (
    <g className="wall-labels">
      {floor.walls.map((w) => {
        const L = wallLength(w);
        if (L * scale < 45) return null;
        const u = wallDir(w);
        const n = leftNormal(u);
        const mid = mul(add(w.a, w.b), 0.5);
        const pos = toScreen(add(mid, mul(n, -(w.thickness / 2 + 14 / scale))));
        let ang = (Math.atan2(u.y, u.x) * 180) / Math.PI;
        if (ang > 90) ang -= 180;
        if (ang < -90) ang += 180;
        return (
          <text
            key={w.id}
            transform={`translate(${pos.x} ${pos.y}) rotate(${ang})`}
            textAnchor="middle"
            dominantBaseline="middle"
          >
            {formatM(L)}
          </text>
        );
      })}
    </g>
  );
}

function MeasureLabel({
  a,
  b,
  toScreen,
  text,
}: {
  a: Point;
  b: Point;
  toScreen: (p: Point) => Point;
  text?: string;
}) {
  const L = dist(a, b);
  if (L < 1) return null;
  const sa = toScreen(a);
  const sb = toScreen(b);
  const m = { x: (sa.x + sb.x) / 2, y: (sa.y + sb.y) / 2 };
  const label = text ?? formatM(L);
  return (
    <g className="measure" transform={`translate(${m.x} ${m.y - 18})`}>
      <rect x={-label.length * 4 - 8} y={-11} width={label.length * 8 + 16} height={22} rx={4} />
      <text textAnchor="middle" dominantBaseline="middle">
        {label}
      </text>
    </g>
  );
}

function SnapMarker({ s, kind }: { s: Point; kind: SnapResult['kind'] }) {
  const color = kind === 'endpoint' ? '#2f6fde' : kind === 'wall' ? '#8e44ad' : kind === 'grid' ? '#888' : kind === 'ghost' ? '#16a085' : '#e0782f';
  if (kind === 'ghost')
    return <path d={`M ${s.x} ${s.y - 6} L ${s.x + 6} ${s.y} L ${s.x} ${s.y + 6} L ${s.x - 6} ${s.y} Z`} fill="none" stroke={color} strokeWidth={2} />;
  if (kind === 'endpoint') return <rect x={s.x - 5} y={s.y - 5} width={10} height={10} fill="none" stroke={color} strokeWidth={2} />;
  if (kind === 'wall')
    return (
      <path
        d={`M ${s.x - 5} ${s.y - 5} L ${s.x + 5} ${s.y + 5} M ${s.x + 5} ${s.y - 5} L ${s.x - 5} ${s.y + 5}`}
        stroke={color}
        strokeWidth={2}
      />
    );
  if (kind === 'grid')
    return (
      <path d={`M ${s.x - 5} ${s.y} L ${s.x + 5} ${s.y} M ${s.x} ${s.y - 5} L ${s.x} ${s.y + 5}`} stroke={color} strokeWidth={1.5} />
    );
  return <circle cx={s.x} cy={s.y} r={4} fill="none" stroke={color} strokeWidth={2} />;
}

/** Liten etikett som visar vad en möbel fäste mot */
function FurnLabel({ p, label, px }: { p: Point; label: string; px: (n: number) => number }) {
  const w = px(label.length * 6.4 + 14);
  return (
    <g pointerEvents="none">
      <rect x={p.x - w / 2} y={p.y - px(9)} width={w} height={px(18)} rx={px(4)} fill="#2f6fde" opacity={0.9} />
      <text x={p.x} y={p.y + px(4)} textAnchor="middle" fontSize={px(11)} fill="#fff" fontWeight={600}>
        {label}
      </text>
    </g>
  );
}

/** Vändyta för rullstol framför WC:n – röd om den krockar med väggar eller möbler */
function WcTurn({ floor, wc, px }: { floor: Floor; wc: Furniture; px: (n: number) => number }) {
  const t = wcTurnArea(floor, wc);
  const c = t.blocked ? '#d14343' : '#2e9b5a';
  return (
    <g pointerEvents="none">
      <circle cx={t.center.x} cy={t.center.y} r={t.r} fill={c} fillOpacity={0.08} stroke={c} strokeWidth={px(1.5)} strokeDasharray={`${px(6)} ${px(4)}`} />
      <text x={t.center.x} y={t.center.y + px(4)} textAnchor="middle" fontSize={px(11)} fill={c} fontWeight={600}>
        {t.blocked ? 'Vändyta Ø 1,3 m ryms inte (krävs i minst ett badrum)' : 'Vändyta Ø 1,3 m'}
      </text>
    </g>
  );
}

/** Ett mått: linje med ändstreck och längden mitt på (live = medan man mäter) */
function MeasureSymbol({ a, b, px, selected, live }: { a: Point; b: Point; px: (n: number) => number; selected?: boolean; live?: boolean }) {
  const L = dist(a, b);
  if (L < 1) return null;
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
  const n = { x: -u.y, y: u.x };
  const t = px(6);
  const col = selected ? '#2f6fde' : '#d35400';
  // Texten läses alltid från vänster eller nerifrån
  let ang = (Math.atan2(u.y, u.x) * 180) / Math.PI;
  if (ang > 90) ang -= 180;
  if (ang <= -90) ang += 180;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const label = measureLabel(measureLength({ a, b }));
  const fs = px(12);
  const w = label.length * fs * 0.58 + px(8);
  return (
    <g pointerEvents="none" opacity={live ? 0.9 : 1}>
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#ffffff" strokeOpacity={0.8} strokeWidth={px(4)} />
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={col} strokeWidth={px(selected ? 2 : 1.4)} strokeDasharray={live ? `${px(5)} ${px(3)}` : undefined} />
      {[a, b].map((p, i) => (
        <g key={i}>
          <line x1={p.x - n.x * t} y1={p.y - n.y * t} x2={p.x + n.x * t} y2={p.y + n.y * t} stroke={col} strokeWidth={px(1.4)} />
          <circle cx={p.x} cy={p.y} r={px(selected ? 4 : 2.2)} fill={selected ? '#ffffff' : col} stroke={col} strokeWidth={px(1.4)} />
        </g>
      ))}
      <g transform={`translate(${mid.x} ${mid.y}) rotate(${ang})`}>
        <rect x={-w / 2} y={-fs * 0.75} width={w} height={fs * 1.5} rx={px(4)} fill="#ffffff" stroke={col} strokeWidth={px(1)} />
        <text x={0} y={fs * 0.36} fontSize={fs} textAnchor="middle" fill={col} fontWeight={600}>
          {label}
        </text>
      </g>
    </g>
  );
}

/** En egen text på ritningen, med pil om den har en (ritas i ritningens mått, som på en utskrift i 1:100) */
function TextSymbol({ t, px, selected, draft }: { t: PlanText; px: (n: number) => number; selected?: boolean; draft?: boolean }) {
  const h = textH(t);
  const lines = textLines(t);
  const s = arrowStart(t, h);
  const color = draft ? '#2b6cb0' : '#1a1a1a';
  const { hw, hh } = textBox(t, h);
  return (
    <g className="plan-text" pointerEvents="none">
      {(selected || draft) && (
        <rect
          x={t.at.x - hw}
          y={t.at.y - hh}
          width={hw * 2}
          height={hh * 2}
          fill={draft ? 'rgba(43,108,176,0.06)' : 'none'}
          stroke="#2b6cb0"
          strokeWidth={px(1.2)}
          strokeDasharray={`${px(4)} ${px(3)}`}
        />
      )}
      {s && t.arrow && (
        <>
          <line x1={s.x} y1={s.y} x2={t.arrow.x} y2={t.arrow.y} stroke={color} strokeWidth={Math.max(h * 0.08, px(1))} />
          <polygon points={[t.arrow, ...arrowHead(s, t.arrow, h * 0.9)].map((p) => `${p.x},${p.y}`).join(' ')} fill={color} />
          {selected && <circle cx={t.arrow.x} cy={t.arrow.y} r={px(5)} fill="#fff" stroke="#2b6cb0" strokeWidth={px(1.5)} />}
        </>
      )}
      <text
        x={t.at.x}
        y={t.at.y - ((lines.length - 1) * 1.25 * h) / 2}
        fontSize={h}
        textAnchor="middle"
        dominantBaseline="central"
        fill={color}
        fillOpacity={t.text.trim() ? 1 : 0.45}
        fontFamily="Arial, Helvetica, sans-serif"
      >
        {lines.map((l, i) => (
          <tspan key={i} x={t.at.x} dy={i ? 1.25 * h : 0}>
            {l || ' '}
          </tspan>
        ))}
      </text>
    </g>
  );
}

/** En anteckning på ritningen: en nål med nummer och lappens början bredvid (ritas i skärmpixlar) */
function NotePin({ n, num, s, selected, draft }: { n: Note; num: number; s: Point; selected?: boolean; draft?: boolean }) {
  const done = !!n.done;
  const fill = draft ? '#fff7c2' : done ? '#cfe8d3' : '#ffd84d';
  const edge = selected ? '#2f6fde' : done ? '#5c9a68' : '#b38b00';
  const head = { x: s.x, y: s.y - 20 };
  const label = draft ? n.text : noteShort(n.text) + (n.replies?.length ? `  💬${n.replies.length}` : '');
  const showLabel = !!label && (!done || selected);
  const w = label.length * 6.4 + 12;
  return (
    <g opacity={done && !selected ? 0.75 : 1}>
      <path d={`M${s.x} ${s.y} L${head.x - 5} ${head.y + 6} L${head.x + 5} ${head.y + 6} Z`} fill={edge} />
      <rect x={head.x - 11} y={head.y - 11} width={22} height={22} rx={4} fill={fill} stroke={edge} strokeWidth={selected ? 2.5 : 1.5} strokeDasharray={draft ? '3 2' : undefined} />
      <text x={head.x} y={head.y + 4.5} fontSize={12.5} fontWeight={700} textAnchor="middle" fill={done ? '#2f6b3c' : '#5a4500'}>
        {done ? '✓' : num}
      </text>
      {showLabel && (
        <g>
          <rect x={head.x + 15} y={head.y - 10} width={w} height={20} rx={4} fill="#ffffff" fillOpacity={0.94} stroke={edge} strokeWidth={1} />
          <text x={head.x + 21} y={head.y + 4} fontSize={11.5} fill="#333">
            {label}
          </text>
        </g>
      )}
    </g>
  );
}

/** Vågrätt eller lodrätt från a (Shift när man klickar ut skalan på underlägget) */
function orthoFrom(a: Point, p: Point): Point {
  return Math.abs(p.x - a.x) >= Math.abs(p.y - a.y) ? { x: p.x, y: a.y } : { x: a.x, y: p.y };
}

/** Punkterna för underläggets skala: två kryss och en linje mellan (skärmpixlar) */
function CalibrateLayer({ a, b, toScreen, live }: { a?: Point; b: Point | null; toScreen: (p: Point) => Point; live: boolean }) {
  if (!a) return null;
  const A = toScreen(a);
  const B = b ? toScreen(b) : null;
  const col = '#c0392b';
  const cross = (p: Point, k: string) => (
    <g key={k}>
      <circle cx={p.x} cy={p.y} r={7} fill="none" stroke="#fff" strokeWidth={4} />
      <circle cx={p.x} cy={p.y} r={7} fill="none" stroke={col} strokeWidth={2} />
      <path d={`M${p.x - 11} ${p.y} H${p.x + 11} M${p.x} ${p.y - 11} V${p.y + 11}`} stroke={col} strokeWidth={1.4} />
    </g>
  );
  return (
    <g pointerEvents="none">
      {B && <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke="#fff" strokeWidth={5} strokeOpacity={0.8} />}
      {B && <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={col} strokeWidth={2} strokeDasharray={live ? '6 4' : undefined} />}
      {cross(A, 'a')}
      {B && cross(B, 'b')}
    </g>
  );
}

/** Underläggets bild i ritningens mått. Ovanpå ritningen blandas den (multiplicera) så att vitt inte döljer något */
function UnderlayImage({ u }: { u: Underlay }) {
  const h = underlayH(u);
  return (
    <image
      href={u.src}
      x={u.c.x - u.w / 2}
      y={u.c.y - h / 2}
      width={u.w}
      height={h}
      preserveAspectRatio="none"
      opacity={u.opacity}
      transform={
        [
          u.rot ? `rotate(${u.rot} ${u.c.x} ${u.c.y})` : '',
          u.flipX ? `translate(${2 * u.c.x} 0) scale(-1 1)` : '',
        ].join(' ').trim() || undefined
      }
      pointerEvents="none"
      style={u.onTop ? { mixBlendMode: 'multiply' } : undefined}
    />
  );
}
