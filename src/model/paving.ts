// Uppfart, gångar och trädgårdsytor (gräsmatta, rabatt) på tomten: svängd infart (mjuk kurva genom klickade punkter), rondell
// (ring med en planterad ö i mitten) och yta med rundade hörn (parkering eller vändplan).
// Ytorna sparas på våningen i marknivå (`floor.paving`). Mått i mm.
import { newId } from './ops';
import { pointInPolygon, polygonArea } from './geometry';
import type { Floor, House, Paving, PavingKind, PavingMat, Point } from './types';

export const PAVING_KINDS: { id: PavingKind; label: string; hint: string }[] = [
  { id: 'vag', label: 'Svängd/gång', hint: 'Klicka punkter längs infarten eller gången – den blir en mjuk kurva. Dubbelklicka, Enter eller högerklick avslutar.' },
  { id: 'rondell', label: 'Rund/rondell', hint: 'Klicka i mitten och sedan där ytterkanten ska gå. I en rondell av grus eller asfalt blir mitten en planterad ö.' },
  { id: 'yta', label: 'Yta', hint: 'Klicka i ett hörn och sedan i motsatt hörn – hörnen rundas av.' },
];

export const PAVING_MATS: { id: PavingMat; label: string; color: string; item: string }[] = [
  { id: 'grus', label: 'Grus', color: '#d8ceb9', item: 'Uppfart grus: schakt, geotextil, bärlager 0–32 och slitlager 0–16' },
  { id: 'asfalt', label: 'Asfalt', color: '#6d6f72', item: 'Uppfart asfalt: schakt, geotextil, bärlager och asfalt 40 mm' },
  { id: 'plattor', label: 'Plattor', color: '#a8a59d', item: 'Gång/uteplats av betongplattor: schakt, bärlager, sättsand och plattor' },
  { id: 'gras', label: 'Gräsmatta', color: '#94bf6e', item: 'Gräsmatta: matjord 10 cm, finplanering och sådd' },
  { id: 'rabatt', label: 'Rabatt', color: '#7b5d43', item: 'Rabatt: planteringsjord 30 cm och täckbark' },
];

/** Hårdgjord yta (uppfart) – annars trädgård */
export const isHard = (m: PavingMat) => m === 'grus' || m === 'asfalt';
/** Ritordning: gräset underst, rabatter överst */
const ORDER: Record<PavingMat, number> = { gras: 0, grus: 1, asfalt: 2, plattor: 3, rabatt: 4 };
export const pavingSorted = (list: Paving[] = []) => list.map((p, i) => ({ p, i })).sort((a, b) => ORDER[a.p.mat] - ORDER[b.p.mat] || a.i - b.i).map((x) => x.p);
/** Höjd över marken i 3D (m) så att ytorna inte flimrar mot varandra */
export const pavingLift = (m: PavingMat) => 0.004 + ORDER[m] * 0.003;
/** Standard för ny yta beroende på material */
export const pavingNew = (m: PavingMat) => (isHard(m) ? { width: 3500, edge: undefined } : { width: 1200, edge: m === 'rabatt' ? undefined : false });

export const pavingMat = (m: PavingMat) => PAVING_MATS.find((x) => x.id === m) ?? PAVING_MATS[0];

/** Standardmått */
export const PAVING_DEFAULT = { width: 3500, r: 7000, island: 3000, corner: 1500 };
export const ISLAND_COLOR = '#a9c48f';
export const EDGE_COLOR = '#9b978f';

/** Våningen där uppfarten ritas: den i marknivå */
export const groundFloorOf = (house: House): Floor | undefined => house.floors.find((f) => f.level === 0) ?? house.floors[0];

/** Mjuk kurva genom punkterna (centripetal Catmull-Rom), ändpunkterna ingår */
export function smoothPath(pts: Point[], perSeg = 14): Point[] {
  if (pts.length < 3) return pts.slice();
  const out: Point[] = [];
  const P = [pts[0], ...pts, pts[pts.length - 1]];
  for (let i = 1; i + 2 < P.length; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    const tj = (a: Point, b: Point, t: number) => t + Math.max(1e-3, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
    const t0 = 0;
    const t1 = tj(p0, p1, t0);
    const t2 = tj(p1, p2, t1);
    const t3 = tj(p2, p3, t2);
    for (let k = 0; k < perSeg; k++) {
      const t = t1 + ((t2 - t1) * k) / perSeg;
      const lerp = (a: Point, b: Point, ta: number, tb: number) => {
        const f = tb - ta < 1e-9 ? 0 : (t - ta) / (tb - ta);
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      };
      const A1 = lerp(p0, p1, t0, t1);
      const A2 = lerp(p1, p2, t1, t2);
      const A3 = lerp(p2, p3, t2, t3);
      const B1 = lerp(A1, A2, t0, t2);
      const B2 = lerp(A2, A3, t1, t3);
      out.push(lerp(B1, B2, t1, t2));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function circle(c: Point, r: number, n = 56): Point[] {
  return Array.from({ length: n }, (_, i) => {
    const t = (2 * Math.PI * i) / n;
    return { x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) };
  });
}

function roundedRect(a: Point, b: Point, r: number): Point[] {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  const R = Math.max(0, Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2));
  if (R < 1)
    return [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
  const out: Point[] = [];
  const corners: [number, number, number][] = [
    [x1 - R, y0 + R, -Math.PI / 2],
    [x1 - R, y1 - R, 0],
    [x0 + R, y1 - R, Math.PI / 2],
    [x0 + R, y0 + R, Math.PI],
  ];
  for (const [cx, cy, a0] of corners)
    for (let k = 0; k <= 8; k++) {
      const t = a0 + ((Math.PI / 2) * k) / 8;
      out.push({ x: cx + R * Math.cos(t), y: cy + R * Math.sin(t) });
    }
  return out;
}

export interface PavingShape {
  /** Ytterkontur */
  outer: Point[];
  /** Hål (rondellens ö) */
  holes: Point[][];
  /** Mittlinje för en infart */
  path?: Point[];
  /** Kantsten: linjer längs kanterna (en infarts ändar räknas inte) */
  edges: Point[][];
}

export function pavingShape(p: Paving): PavingShape {
  if (p.kind === 'rondell') {
    const r = p.r ?? PAVING_DEFAULT.r;
    const isl = Math.min(r - 1500, p.island ?? PAVING_DEFAULT.island);
    const outer = circle(p.pts[0], r);
    const holes = isl > 300 ? [circle(p.pts[0], isl, 40)] : [];
    return { outer, holes, edges: [[...outer, outer[0]], ...holes.map((h) => [...h, h[0]])] };
  }
  if (p.kind === 'yta') {
    const outer = roundedRect(p.pts[0], p.pts[1] ?? p.pts[0], p.r ?? PAVING_DEFAULT.corner);
    return { outer, holes: [], edges: [[...outer, outer[0]]] };
  }
  // Svängd infart: mittlinjen förskjuts åt båda håll
  const path = smoothPath(p.pts);
  const w = (p.width ?? PAVING_DEFAULT.width) / 2;
  const left: Point[] = [];
  const right: Point[] = [];
  path.forEach((q, i) => {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(path.length - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L = Math.hypot(dx, dy) || 1;
    const n = { x: -dy / L, y: dx / L };
    left.push({ x: q.x + n.x * w, y: q.y + n.y * w });
    right.push({ x: q.x - n.x * w, y: q.y - n.y * w });
  });
  return { outer: [...left, ...right.reverse()], holes: [], path, edges: [left, right.slice().reverse()] };
}

const lineLength = (l: Point[]) => l.reduce((s, q, i) => (i ? s + Math.hypot(q.x - l[i - 1].x, q.y - l[i - 1].y) : 0), 0);

/** Yta (m²), kantsten (m) och öns yta (m²) */
export function pavingAmounts(p: Paving) {
  const s = pavingShape(p);
  const island = s.holes.reduce((a, h) => a + Math.abs(polygonArea(h)), 0);
  const area = (Math.abs(polygonArea(s.outer)) - island) / 1e6;
  const edge = p.edge === false ? 0 : s.edges.reduce((a, l) => a + lineLength(l), 0) / 1000;
  return { area, edge, island: island / 1e6 };
}

/** Översta ytan under punkten (eller undefined) */
export function hitPaving(floor: Floor, p: Point): Paving | undefined {
  const list = pavingSorted(floor.paving);
  for (let i = list.length - 1; i >= 0; i--) {
    const s = pavingShape(list[i]);
    if (pointInPolygon(p, s.outer) && !s.holes.some((h) => pointInPolygon(p, h))) return list[i];
  }
  return undefined;
}

const round = (p: Point) => ({ x: Math.round(p.x / 10) * 10, y: Math.round(p.y / 10) * 10 });

export function addPaving(floor: Floor, kind: PavingKind, mat: PavingMat, pts: Point[], extra: Partial<Paving> = {}): { floor: Floor; id: string } {
  const p: Paving = { id: newId('u'), kind, mat, pts: pts.map(round), ...extra };
  return { floor: { ...floor, paving: [...(floor.paving ?? []), p] }, id: p.id };
}

export function updatePaving(floor: Floor, id: string, patch: Partial<Omit<Paving, 'id'>>): Floor {
  return { ...floor, paving: (floor.paving ?? []).map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}

export function deletePaving(floor: Floor, id: string): Floor {
  return { ...floor, paving: (floor.paving ?? []).filter((p) => p.id !== id) };
}

/** SVG-väg (fill-rule evenodd) för ytan med hål */
export function pavingSvgPath(s: PavingShape): string {
  const ring = (pts: Point[]) => `M ${pts.map((p) => `${p.x} ${p.y}`).join(' L ')} Z`;
  return [ring(s.outer), ...s.holes.map(ring)].join(' ');
}
