// Solceller på taket: grupper av paneler i rader och kolumner på ett takfall. Bara gruppens läge och storlek
// sparas (house.solar). Var panelerna hamnar räknas fram ur takmodellen, och paneler som inte får plats
// (takets kant, takkupa, skorsten, takfönster) utelämnas av sig själva.
// Elproduktionen räknas timme för timme mitt i varje månad: solens läge, panelens riktning och lutning, och
// vad som skuggar (taket, skorstenar, träd, markens lutning). Instrålningen är NASA POWER:s medelvärden.
import { planeZ } from './ceiling';
import { chimneyOutline, chimneys, type Chimney } from './chimney';
import { pointInPolygon, polygonArea } from './geometry';
import { northDeg, planBearing, rotateCW } from './north';
import { newId } from './ops';
import { roofModel, type P3, type RoofModel, type RoofPoly } from './roof';
import { builtRoofWindows, overlap, samePlane, type RoofWin } from './roofwindow';
import { shaded, sunPosition, sunScene } from './sun';
import type { ClimateZone, House, Point, SolarField } from './types';

/** En vanlig panel 2026: kortsida, långsida (mm) och effekt (W) */
export const PANEL = { w: 1134, l: 1762, watt: 450, gap: 20 };
/** Fritt runt panelerna till takfallets kanter (mm) */
export const EDGE = 200;
/** Panelernas ovansida över takytan (mm) */
export const PANEL_TOP = 125;
/** På ett nästan platt tak ställs panelerna upp på ställningar */
const FLAT = 5;
const RACK = 10;

export interface SolarPanel {
  key: string;
  col: number;
  row: number;
  /** Mitten på ovansidan, och hörnen (nedre vänster, nedre höger, övre höger, övre vänster) */
  c: P3;
  corners: P3[];
  /** Borttagen för hand */
  off: boolean;
  /** Får inte plats här */
  blocked: boolean;
}

export interface SolarGroup {
  f: SolarField;
  poly: RoofPoly | null;
  a: Point;
  u: Point;
  n: P3;
  /** Panelernas lutning (grader) och kompassriktningen de vetter mot */
  tilt: number;
  bearing: number;
  rack: boolean;
  panels: SolarPanel[];
  /** De som sitter på taket */
  on: SolarPanel[];
}

interface Env {
  house: House;
  model: RoofModel | null;
  roofs: RoofPoly[];
  chs: Chimney[];
  wins: RoofWin[];
}
const envOf = (house: House): Env => {
  const model = roofModel(house);
  return { house, model, roofs: (model?.polys ?? []).filter((p) => p.kind === 'roof'), chs: chimneys(house).filter((c) => c.roofZ !== null), wins: builtRoofWindows(house) };
};

/** Takytan man ser uppifrån vid en punkt */
function topPoly(roofs: RoofPoly[], p: Point): RoofPoly | null {
  let best: RoofPoly | null = null;
  let z = -Infinity;
  for (const q of roofs) {
    if (!pointInPolygon(p, q.pts)) continue;
    const qz = planeZ(q, p);
    if (qz !== null && qz > z) [best, z] = [q, qz];
  }
  return best;
}

/** Axlar för paneler på en takyta: a längs takfoten, u uppför, och hur de lutar */
function axes(house: House, poly: RoofPoly, at: Point) {
  const z = planeZ(poly, at)!;
  const gx = (planeZ(poly, { x: at.x + 1000, y: at.y })! - z) / 1000;
  const gy = (planeZ(poly, { x: at.x, y: at.y + 1000 })! - z) / 1000;
  const g = Math.hypot(gx, gy);
  const roofTilt = (Math.atan(g) * 180) / Math.PI;
  const rack = roofTilt < FLAT;
  let u: Point;
  if (!rack) u = { x: gx / g, y: gy / g };
  else {
    // Längs taket, åt det håll som vetter mest mot söder
    const al = poly.along;
    const south = (v: Point) => Math.cos(((planBearing(house, { x: -v.x, y: -v.y }) - 180) * Math.PI) / 180);
    u = [{ x: al.x, y: al.y }, { x: -al.x, y: -al.y }, { x: -al.y, y: al.x }, { x: al.y, y: -al.x }].reduce((b, v) => (south(v) > south(b) + 1e-6 ? v : b));
  }
  const tilt = rack ? RACK : roofTilt;
  const t = (tilt * Math.PI) / 180;
  const n: P3 = { x: -u.x * Math.sin(t), y: -u.y * Math.sin(t), z: Math.cos(t) };
  return { u, a: { x: -u.y, y: u.x }, tilt, rack, n, bearing: planBearing(house, { x: -u.x, y: -u.y }) };
}

function place(env: Env, f: SolarField, taken: Point[][]): SolarGroup {
  const { house, roofs } = env;
  const poly = topPoly(roofs, f.at);
  const ax = poly ? axes(house, poly, f.at) : { u: { x: 0, y: -1 }, a: { x: 1, y: 0 }, tilt: 0, rack: false, n: { x: 0, y: 0, z: 1 }, bearing: 180 };
  const { a, u, n } = ax;
  const [W, L] = f.lying ? [PANEL.l, PANEL.w] : [PANEL.w, PANEL.l];
  const t = (ax.tilt * Math.PI) / 180;
  const cos = Math.cos(t);
  const stepA = W + PANEL.gap;
  // Uppställda rader behöver luft emellan så att de inte skuggar varandra
  const stepU = ax.rack ? L * cos + 3 * L * Math.sin(t) : (L + PANEL.gap) * cos;
  const plane = poly ? roofs.filter((p) => samePlane(p, poly, f.at)) : [];
  const off = new Set(f.off ?? []);
  const own: Point[][] = [];
  const panels: SolarPanel[] = [];
  const xy = (o: Point, i: number, j: number) => ({ x: o.x + a.x * i + u.x * j, y: o.y + a.y * i + u.y * j });
  for (let row = 0; row < f.rows; row++)
    for (let col = 0; col < f.cols; col++) {
      const m = xy(f.at, (col - f.anchor[0]) * stepA, (row - f.anchor[1]) * stepU);
      const hw = W / 2, hl = (L / 2) * cos;
      const foot = [xy(m, -hw, -hl), xy(m, hw, -hl), xy(m, hw, hl), xy(m, -hw, hl)];
      const z0 = poly ? planeZ(poly, m)! : 0;
      const top = ax.rack ? z0 + PANEL_TOP + (L / 2) * Math.sin(t) : z0 + PANEL_TOP / cos;
      const corners = foot.map((p, i) => ({ ...p, z: top + (i < 2 ? -1 : 1) * (L / 2) * Math.sin(t) }));
      const key = `${col}:${row}`;
      let blocked = !poly;
      if (poly) {
        const ew = hw + EDGE, el = hl + EDGE * cos;
        for (const i of [-ew, -ew / 3, ew / 3, ew])
          for (const j of [-el, -el / 3, el / 3, el]) {
            if (blocked) break;
            const p = xy(m, i, j);
            if (!plane.some((q) => pointInPolygon(p, q.pts))) blocked = true;
            else {
              const z = planeZ(poly, p)!;
              blocked = roofs.some((q) => pointInPolygon(p, q.pts) && planeZ(q, p)! > z + 30);
            }
          }
        blocked ||= env.chs.some((c) => overlap(rect(chimneyOutline(c, 200)), foot, 0));
        blocked ||= env.wins.some((w) => overlap(w.hole, foot, 100));
        blocked ||= taken.some((o) => overlap(o, foot, 5));
      }
      const isOff = off.has(key);
      if (!blocked && !isOff) own.push(foot);
      panels.push({ key, col, row, c: { ...m, z: top }, corners, off: isOff, blocked });
    }
  taken.push(...own);
  return { f, poly, a, u, n, tilt: ax.tilt, bearing: ax.bearing, rack: ax.rack, panels, on: panels.filter((p) => !p.blocked && !p.off) };
}

/** Rektangeln runt en kontur (skorstenen kan vara rund) */
function rect(pts: Point[]): Point[] {
  if (pts.length === 4) return pts;
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}

const groupCache = new WeakMap<House, SolarGroup[]>();
export function solarGroups(house: House): SolarGroup[] {
  const hit = groupCache.get(house);
  if (hit) return hit;
  const out: SolarGroup[] = [];
  if (house.solar?.fields.length) {
    const env = envOf(house);
    const taken: Point[][] = [];
    for (const f of house.solar.fields) out.push(place(env, f, taken));
  }
  groupCache.set(house, out);
  return out;
}

export const solarCount = (house: House) => solarGroups(house).reduce((s, g) => s + g.on.length, 0);
/** Toppeffekt (kW) */
export const solarPeak = (house: House) => (solarCount(house) * PANEL.watt) / 1000;

// ---------- Takfallen och att fylla dem ----------

export interface RoofFace {
  key: string;
  polys: RoofPoly[];
  /** En punkt på takfallet som syns uppifrån */
  at: Point;
  area: number;
  tilt: number;
  bearing: number;
  rack: boolean;
}

/** Takfallen som är stora nog för paneler, bäst väderstreck först */
export function roofFaces(house: House): RoofFace[] {
  const { roofs } = envOf(house);
  const groups: RoofPoly[][] = [];
  for (const p of roofs) {
    if (p.facet) continue;
    const g = groups.find((x) => x[0].wing === p.wing && samePlane(x[0], p, p.pts[0]));
    if (g) g.push(p);
    else groups.push([p]);
  }
  const out: RoofFace[] = [];
  for (const polys of groups) {
    const big = polys.reduce((b, p) => (Math.abs(polygonArea(p.pts)) > Math.abs(polygonArea(b.pts)) ? p : b));
    const at = { x: big.pts.reduce((s, p) => s + p.x, 0) / big.pts.length, y: big.pts.reduce((s, p) => s + p.y, 0) / big.pts.length };
    const ax = axes(house, big, at);
    const area = polys.reduce((s, p) => s + Math.abs(polygonArea(p.pts)), 0) / 1e6 / (ax.rack ? 1 : Math.cos((ax.tilt * Math.PI) / 180));
    if (area < 5) continue;
    out.push({ key: `${Math.round(at.x)},${Math.round(at.y)}`, polys, at, area, tilt: ax.tilt, bearing: ax.bearing, rack: ax.rack });
  }
  const south = (f: RoofFace) => Math.cos(((f.bearing - 180) * Math.PI) / 180) * Math.sin((f.tilt * Math.PI) / 180);
  return out.sort((p, q) => south(q) - south(p));
}

/** Ligger gruppen på takfallet? Jämförs på läget, för takmodellen räknas om och ger nya objekt varje gång. */
export const onFace = (face: RoofFace, g: SolarGroup) => !!g.poly && face.polys.some((p) => pointInPolygon(g.f.at, p.pts) && samePlane(p, g.poly!, g.f.at));

/** Så många paneler som får plats på takfallet, i ett rakt rutnät. null om ingen får plats. */
export function fillFace(house: House, face: RoofFace): SolarField | null {
  const env = envOf(house);
  const others = solarGroups(house).filter((g) => !onFace(face, g)).flatMap((g) => g.on.map((p) => p.corners as Point[]));
  const { a, u } = axes(house, face.polys[0], face.at);
  const pts = face.polys.flatMap((p) => p.pts);
  const A = pts.map((p) => p.x * a.x + p.y * a.y), U = pts.map((p) => p.x * u.x + p.y * u.y);
  const [a0, a1, u0, u1] = [Math.min(...A), Math.max(...A), Math.min(...U), Math.max(...U)];
  let best: { g: SolarGroup; n: number } | null = null;
  for (const lying of [false, true]) {
    const [W, L] = lying ? [PANEL.l, PANEL.w] : [PANEL.w, PANEL.l];
    const t = (face.tilt * Math.PI) / 180;
    const sa = W + PANEL.gap;
    const su = face.rack ? L * Math.cos(t) + 3 * L * Math.sin(t) : (L + PANEL.gap) * Math.cos(t);
    const cols = Math.ceil((a1 - a0) / sa), rows = Math.ceil((u1 - u0) / su);
    if (cols * rows > 1500) continue;
    // Prova några lägen: från kanten, och mitt på takfallet
    const phases = (lo: number, hi: number, s: number, half: number) => {
      const n = Math.floor((hi - lo - 2 * EDGE) / s);
      const mid = (lo + hi) / 2 - ((n - 1) * s) / 2;
      return [mid, lo + EDGE + half + 5, lo + EDGE + half + s / 3, lo + EDGE + half + (2 * s) / 3];
    };
    for (const pa of phases(a0, a1, sa, W / 2))
      for (const pu of phases(u0, u1, su, (L / 2) * Math.cos(t))) {
        // Rutan närmast takfallets mitt är fästpunkten, så att gruppen alltid hittar sitt takfall
        const fa = face.at.x * a.x + face.at.y * a.y, fu = face.at.x * u.x + face.at.y * u.y;
        const ka = Math.round((fa - pa) / sa), ku = Math.round((fu - pu) / su);
        const xa = pa + ka * sa, xu = pu + ku * su;
        const at = { x: a.x * xa + u.x * xu, y: a.y * xa + u.y * xu };
        if (!face.polys.some((p) => pointInPolygon(at, p.pts))) continue;
        const ca = Math.ceil((xa - a0) / sa), cu = Math.ceil((xu - u0) / su);
        const f: SolarField = { id: 'sol', at, cols: cols + 1, rows: rows + 1, anchor: [ca, cu], ...(lying ? { lying: true } : {}) };
        const g = place(env, f, others.slice());
        if (!best || g.on.length > best.n) best = { g, n: g.on.length };
      }
  }
  if (!best || !best.n) return null;
  // Skär bort tomma rader och kolumner, och fäst gruppen i en panel som finns
  const { g } = best;
  const cs = g.on.map((p) => p.col), rs = g.on.map((p) => p.row);
  const [c0, c1, r0, r1] = [Math.min(...cs), Math.max(...cs), Math.min(...rs), Math.max(...rs)];
  const near = g.on.reduce((b, p) => (Math.hypot(p.col - (c0 + c1) / 2, p.row - (r0 + r1) / 2) < Math.hypot(b.col - (c0 + c1) / 2, b.row - (r0 + r1) / 2) ? p : b));
  return { ...g.f, id: newId('sol'), at: { x: Math.round(near.c.x), y: Math.round(near.c.y) }, cols: c1 - c0 + 1, rows: r1 - r0 + 1, anchor: [near.col - c0, near.row - r0] };
}

/** Fyll takfallet: ersätter grupperna som redan ligger där */
export function withFilledFace(house: House, face: RoofFace): { house: House; id: string } | null {
  const f = fillFace(house, face);
  if (!f) return null;
  const keep = solarGroups(house).filter((g) => !onFace(face, g)).map((g) => g.f);
  return { house: { ...house, solar: { ...house.solar, fields: [...keep, f] } }, id: f.id };
}

export const updateSolar = (house: House, id: string, patch: Partial<SolarField>): House => ({
  ...house,
  solar: { ...house.solar, fields: (house.solar?.fields ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f)) },
});

export function deleteSolar(house: House, id: string): House {
  const fields = (house.solar?.fields ?? []).filter((f) => f.id !== id);
  if (fields.length) return { ...house, solar: { ...house.solar, fields } };
  const h = { ...house };
  delete h.solar;
  return h;
}

/** Ny storlek. Fästpunkten måste ligga kvar i rutnätet – flytta den annars till en ruta som finns. */
export function resizeSolar(house: House, id: string, cols: number, rows: number): House {
  const g = solarGroups(house).find((x) => x.f.id === id);
  if (!g) return house;
  const anchor: [number, number] = [Math.min(g.f.anchor[0], cols - 1), Math.min(g.f.anchor[1], rows - 1)];
  const p = g.panels.find((x) => x.col === anchor[0] && x.row === anchor[1]);
  const at = p ? { x: Math.round(p.c.x), y: Math.round(p.c.y) } : g.f.at;
  return updateSolar(house, id, { cols, rows, anchor, at, off: g.f.off?.filter((k) => { const [c, r] = k.split(':').map(Number); return c < cols && r < rows; }) });
}

/** Ta bort en enskild panel, eller lägg tillbaka den */
export function togglePanel(house: House, id: string, key: string): House {
  const f = house.solar?.fields.find((x) => x.id === id);
  if (!f) return house;
  const off = f.off?.includes(key) ? f.off.filter((k) => k !== key) : [...(f.off ?? []), key];
  return updateSolar(house, id, { off: off.length ? off : undefined });
}

// ---------- Elproduktion ----------

/** Solinstrålning mot vågrät yta, kWh/m² per månad: total och diffus. NASA POWER, medelvärden för orten. */
const SUN: Record<ClimateZone, { lat: number; g: number[]; d: number[] }> = {
  syd: { lat: 55.6, g: [15, 31, 77, 127, 168, 176, 168, 135, 91, 47, 18, 10], d: [9, 17, 37, 54, 72, 77, 77, 66, 44, 25, 11, 6] },
  vast: { lat: 57.7, g: [12, 28, 75, 124, 169, 180, 170, 134, 87, 43, 15, 8], d: [8, 16, 36, 54, 71, 74, 76, 65, 43, 23, 10, 6] },
  stockholm: { lat: 59.3, g: [9, 24, 68, 121, 169, 181, 175, 137, 82, 37, 12, 5], d: [6, 14, 34, 53, 70, 74, 75, 63, 40, 20, 8, 4] },
  mellan: { lat: 60.6, g: [9, 26, 74, 115, 148, 164, 154, 120, 75, 36, 11, 5], d: [6, 16, 39, 61, 80, 88, 88, 67, 40, 20, 7, 4] },
  norrkust: { lat: 63.8, g: [4, 21, 68, 113, 164, 177, 167, 126, 71, 29, 7, 2], d: [4, 14, 37, 54, 72, 82, 79, 62, 38, 18, 5, 2] },
  inrenorr: { lat: 63.2, g: [5, 21, 63, 110, 142, 161, 153, 115, 65, 29, 8, 2], d: [4, 13, 37, 65, 84, 90, 88, 67, 39, 18, 6, 2] },
  fjall: { lat: 67.9, g: [1, 15, 59, 112, 148, 153, 145, 105, 56, 21, 3, 0], d: [1, 10, 35, 69, 91, 95, 85, 64, 36, 14, 3, 0] },
};
/** Förluster i paneler, kablar och växelriktare, värme, smuts och reflexer */
const PERFORMANCE = 0.8;
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

interface Ray {
  d: P3;
  sin: number;
  /** Andel av månadens direkta sol som kommer den här timmen */
  w: number;
}
interface MonthSun {
  g: number;
  b: number;
  d: number;
  /** Hur stor del av det diffusa ljuset som kommer från himlen närmast solen */
  ai: number;
  rays: Ray[];
}

function months(house: House): MonthSun[] {
  const { lat, g, d } = SUN[house.energy?.ort ?? 'stockholm'];
  return g.map((G, i) => {
    const rays: Ray[] = [];
    let H0 = 0, sum = 0;
    for (let hour = 0.25; hour < 24; hour += 0.5) {
      const { elevation, azimuth } = sunPosition({ hour, month: i + 1 }, lat);
      if (elevation <= 0) continue;
      const sin = Math.sin((elevation * Math.PI) / 180);
      H0 += sin * 0.5 * 1.361 * DAYS[i];
      if (elevation < 2) continue;
      const v = rotateCW({ x: 0, y: -1 }, northDeg(house) + azimuth);
      const c = Math.sqrt(1 - sin * sin);
      const w = sin * Math.exp(-0.35 / sin);
      sum += w;
      rays.push({ d: { x: v.x * c, y: v.y * c, z: sin }, sin, w });
    }
    for (const r of rays) r.w /= sum;
    const b = Math.max(0, G - d[i]);
    return { g: G, b, d: d[i], ai: H0 > 0 ? Math.min(0.8, b / H0) : 0, rays };
  });
}

/** kWh/m² på en lutande yta en månad. lit = andel av ytan som solen når i en viss stråle. */
function plane(m: MonthSun, n: P3, tilt: number, lit?: (r: Ray) => number): number {
  const cosT = Math.cos((tilt * Math.PI) / 180);
  let beam = 0;
  for (const r of m.rays) {
    const cosI = r.d.x * n.x + r.d.y * n.y + r.d.z * n.z;
    if (cosI <= 0) continue;
    beam += ((r.w * cosI) / r.sin) * (lit ? lit(r) : 1);
  }
  return (m.b + m.d * m.ai) * beam + m.d * (1 - m.ai) * ((1 + cosT) / 2) + 0.2 * m.g * ((1 - cosT) / 2);
}

/** Årsproduktion per kW utan skugga, för ett takfall */
export function faceYield(house: House, face: Pick<RoofFace, 'tilt' | 'bearing'>): number {
  const v = rotateCW({ x: 0, y: -1 }, northDeg(house) + face.bearing);
  const t = (face.tilt * Math.PI) / 180;
  const n = { x: v.x * Math.sin(t), y: v.y * Math.sin(t), z: Math.cos(t) };
  return months(house).reduce((s, m) => s + plane(m, n, face.tilt), 0) * PERFORMANCE;
}

export interface SolarYield {
  count: number;
  /** Toppeffekt, kW */
  peak: number;
  /** kWh per år och per månad */
  year: number;
  month: number[];
  /** Hur mycket skuggor tar bort (0–1) */
  shade: number;
  /** kWh per år för varje grupp, och för varje panel (gruppens id + panelens nyckel) */
  byGroup: Map<string, number>;
  byPanel: Map<string, number>;
}

const yieldCache = new WeakMap<House, SolarYield>();
export function solarYield(house: House): SolarYield {
  const hit = yieldCache.get(house);
  if (hit) return hit;
  const groups = solarGroups(house);
  const out: SolarYield = { count: solarCount(house), peak: solarPeak(house), year: 0, month: Array(12).fill(0), shade: 0, byGroup: new Map(), byPanel: new Map() };
  if (out.count) {
    const ms = months(house);
    const sc = sunScene(house);
    const chs = chimneys(house).filter((c) => c.roofZ !== null);
    const kw = (PANEL.watt / 1000) * PERFORMANCE;
    let free = 0;
    for (const g of groups) {
      let sum = 0;
      const clear = ms.map((m) => plane(m, g.n, g.tilt));
      for (const p of g.on) {
        // Tre punkter på panelen, strax ovanför glaset
        const [bl, br, tr, tl] = p.corners;
        const pts = [bl, br, { x: (tl.x + tr.x) / 2, y: (tl.y + tr.y) / 2, z: (tl.z + tr.z) / 2 }].map((q) => ({
          x: q.x * 0.8 + p.c.x * 0.2 + g.n.x * 30, y: q.y * 0.8 + p.c.y * 0.2 + g.n.y * 30, z: q.z * 0.8 + p.c.z * 0.2 + g.n.z * 30,
        }));
        const lit = (r: Ray) => pts.filter((q) => !shaded(sc, q, r.d) && !chs.some((c) => behindChimney(c, q, r.d))).length / 3;
        let e = 0;
        ms.forEach((m, i) => {
          const v = plane(m, g.n, g.tilt, lit) * kw;
          e += v;
          out.month[i] += v;
          free += clear[i] * kw;
        });
        out.byPanel.set(`${g.f.id}/${p.key}`, e);
        sum += e;
      }
      out.byGroup.set(g.f.id, sum);
      out.year += sum;
    }
    out.shade = free > 0 ? Math.max(0, 1 - out.year / free) : 0;
  }
  yieldCache.set(house, out);
  return out;
}

/** Skymmer skorstenen solen? */
function behindChimney(c: Chimney, p: P3, d: P3): boolean {
  const L = Math.hypot(d.x, d.y);
  const [dx, dy] = [c.center.x - p.x, c.center.y - p.y];
  const along = (dx * d.x + dy * d.y) / L;
  if (along <= 0 || Math.abs((dx * d.y - dy * d.x) / L) > c.size / 2) return false;
  return p.z + (d.z / L) * along < c.top;
}

/**
 * Hur stor del av solelen man hinner använda själv, utan batteri (0–1). Tumregel: ca 30 % när solcellerna ger
 * lika mycket på ett år som huset använder, mer för en liten anläggning och mindre för en stor.
 */
export const ownUseShare = (made: number, used: number) => (made > 0 && used > 0 ? Math.min(0.9, Math.max(0.05, 0.3 * (made / used) ** -0.65)) : 0);
