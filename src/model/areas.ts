// Husets areor enligt mätreglerna i SS 21054 (Area och volym för byggnader), så som de återges i
// SIS och Skatteverkets broschyrer om att mäta småhus:
// - BOA (boarea) och BIA (biarea) mäts på insidan av ytterväggarna. Innerväggarna räknas in (högst
//   30 cm av en tjock vägg), och trappor räknas som golv på varje plan.
// - Garage, pannrum (teknikrum), uterum och förråd som bara nås utifrån är alltid biarea.
// - Källare är biarea. I en suterrängvåning är det som ligger inom 6 m från en yttervägg där golvet
//   ligger i nivå med eller över marken boarea.
// - Under snedtak mäts golvet där takhöjden är minst 1,90 m, och 60 cm till ut under snedtaket.
// - BTA (bruttoarea) mäts till utsidan av ytterväggarna. OPA (öppenarea) är carport, altan och balkong
//   med öppna sidor.
import { builtBalconies } from './balcony';
import { ceilingAt } from './ceiling';
import { add, clipToConvex, leftNormal, mul, pointInPolygon, polygonArea, projectOnSegment, sub, normalize } from './geometry';
import { floorBelow, floorElevations, floorHeight, floorToFloor, sortedFloors, stairGeometry } from './levels';
import { openingSides } from './openinglist';
import { builtArea } from './plot';
import { kneeOf, roofModel } from './roof';
import { detectRooms, outerContours, roomAt, roomPolygons, type Room } from './rooms';
import { terrain } from './terrain';
import { isOuterKind, type Floor, type House, type Point, type Wall } from './types';

export const MIN_HEIGHT = 1900;
const BESIDE = 600;
const SUTERRANG = 6000;

export interface AreaSums {
  boa: number;
  bia: number;
  bta: number;
  opa: number;
}
export interface FloorAreas extends AreaSums {
  id: string;
  name: string;
}
/** En del av biarean: vilket rum och varför */
export interface BiaPart {
  floor: string;
  room: string;
  area: number;
  why: string;
}
export interface HouseAreas {
  floors: FloorAreas[];
  total: AreaSums;
  /** Byggnadsarea (m²) */
  bya: number;
  biaParts: BiaPart[];
  /** Golv som inte räknas för att taket är för lågt (m²) */
  low: number;
}

type Field = (p: Point) => number;

/** Ytan (mm²) av den del av polygonen där f ≥ 0. f räknas i ett rutnät och antas vara rak mellan punkterna. */
function areaWhere(poly: Point[], f: Field, step = 100): number {
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const nx = Math.ceil((x1 - x0) / step);
  const ny = Math.ceil((y1 - y0) / step);
  const node: { x: number; y: number; v: number }[][] = [];
  for (let j = 0; j <= ny; j++) {
    node.push([]);
    for (let i = 0; i <= nx; i++) {
      const p = { x: x0 + i * step, y: y0 + j * step };
      node[j].push({ ...p, v: f(p) });
    }
  }
  // Räkna bort bitarna där f < 0
  let out = 0;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const [a, b, c, d] = [node[j][i], node[j][i + 1], node[j + 1][i + 1], node[j + 1][i]];
      const drop = (t: { x: number; y: number; v: number }[]) => {
        const piece: Point[] = [];
        t.forEach((p, k) => {
          const q = t[(k + 1) % t.length];
          if (p.v < 0) piece.push(p);
          if (p.v < 0 !== q.v < 0) {
            const s = p.v / (p.v - q.v);
            piece.push({ x: p.x + s * (q.x - p.x), y: p.y + s * (q.y - p.y) });
          }
        });
        if (piece.length >= 3 && Math.abs(polygonArea(piece)) > 1) out += Math.abs(polygonArea(clipToConvex(poly, piece)));
      };
      if ([a, b, c, d].every((p) => p.v >= 0)) continue;
      if ([a, b, c, d].every((p) => p.v < 0)) drop([a, b, c, d]);
      else {
        drop([a, b, c]);
        drop([a, c, d]);
      }
    }
  return Math.max(0, Math.abs(polygonArea(poly)) - out);
}

const both = (a: Field | null, b: Field | null): Field | null => (a && b ? (p) => Math.min(a(p), b(p)) : (a ?? b));
const measure = (poly: Point[], f: Field | null) => (f ? areaWhere(poly, f) : Math.abs(polygonArea(poly))) / 1e6;

const DIRS = Array.from({ length: 16 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 8), y: Math.sin((i * Math.PI) / 8) }));

/** Snedtak: fältet är ≥ 0 där golvet ska mätas (1,90 m takhöjd, eller högst 60 cm därifrån). null = hela våningen mäts */
function headroom(house: House, floor: Floor, elev: number): Field | null {
  if (floorHeight(floor) < MIN_HEIGHT) return () => -1;
  if (!kneeOf(floor)) return null;
  const model = roofModel(house);
  if (!model) return null;
  const prints = outerContours(floor);
  const cache = new Map<string, number>();
  const h = (p: Point) => {
    const k = `${Math.round(p.x)},${Math.round(p.y)}`;
    let v = cache.get(k);
    if (v === undefined) {
      const z = ceilingAt(model, floor, elev, p);
      const inside = z !== null || prints.some((o) => pointInPolygon(p, o));
      v = (z !== null ? z - elev : inside ? floorHeight(floor) : 0) - MIN_HEIGHT;
      cache.set(k, v);
    }
    return v;
  };
  return (p) => {
    let v = h(p);
    // Högsta taket inom 60 cm
    for (const d of DIRS) {
      const q = { x: p.x + d.x * BESIDE, y: p.y + d.y * BESIDE };
      if (prints.some((o) => pointInPolygon(q, o))) v = Math.max(v, h(q));
    }
    return v;
  };
}

/** Rum som man kan bo i – härifrån räknas vad som nås inifrån bostaden */
const LIVING = new Set(['vardagsrum', 'kok', 'sovrum', 'badrum', 'wc', 'tvatt', 'hall', 'kladkammare', 'kontor', 'ovrigt']);

/** Rummen som nås inifrån bostaden genom dörrar, öppningar och zongränser på våningen */
function reachable(floor: Floor, rooms: Room[]): Set<Room> {
  const seen = new Set(rooms.filter((r) => LIVING.has(r.type)));
  if (!seen.size) return new Set(rooms);
  const links: [Room, Room][] = [];
  const link = (a: Room | null, b: Room | null) => {
    if (a && b && a !== b) links.push([a, b]);
  };
  for (const o of floor.openings) {
    if (o.kind === 'fonster') continue;
    const w = floor.walls.find((x) => x.id === o.wallId);
    if (w) link(...openingSides(o, w, rooms));
  }
  for (const r of rooms)
    r.inner.forEach((a, i) => {
      if (!r.zoneEdges?.[i]) return;
      const b = r.inner[(i + 1) % r.inner.length];
      const n = mul(leftNormal(normalize(sub(b, a))), 50);
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      link(roomAt(rooms, add(m, n)), roomAt(rooms, sub(m, n)));
    });
  const outdoor = (r: Room) => r.type === 'ute' || r.type === 'carport';
  for (let changed = true; changed; ) {
    changed = false;
    for (const [a, b] of links)
      if (seen.has(a) !== seen.has(b)) {
        const next = seen.has(a) ? b : a;
        if (outdoor(next)) continue;
        seen.add(next);
        changed = true;
      }
  }
  return seen;
}

/** Varför rummet är biarea på ett plan ovan mark, eller null om det är boarea */
function biaReason(r: Room, reached: Set<Room>): string | null {
  if (r.type === 'garage') return 'garage';
  if (r.type === 'carport') return 'ouppvärmt garage';
  if (r.type === 'teknik') return 'teknikrum (pannrum)';
  if (r.type === 'uterum') return 'uterum, används inte hela året';
  if (r.type === 'forrad' && !reached.has(r)) return 'förråd som bara nås utifrån';
  return null;
}

const cache = new WeakMap<House, HouseAreas>();

export function houseAreas(house: House): HouseAreas {
  const hit = cache.get(house);
  if (hit) return hit;
  const elevs = floorElevations(house);
  const ground = terrain(house);
  const floors: FloorAreas[] = [];
  const biaParts: BiaPart[] = [];
  let low = 0;

  for (const floor of sortedFloors(house)) {
    if (!floor.walls.length) continue;
    const elev = elevs.get(floor.id) ?? 0;
    const rooms = detectRooms(floor);
    const reached = reachable(floor, rooms);
    const sum: AreaSums = { boa: 0, bia: 0, bta: 0, opa: 0 };

    // Vad som finns på andra sidan av varje väggbit runt rummen
    const openSide = (w: Wall) => w.kind === 'oppen' || w.kind === 'racke';
    const open = new Set<number>();
    const free: [Point, Point][] = []; // ytterväggar (insidan) där golvet ligger i nivå med eller över marken
    roomPolygons(floor, (e, i) => {
      const other = roomAt(rooms, add(e.mid, mul(e.out, e.outer + 80)));
      if (!other && openSide(e.wall)) open.add(i);
      if (!other && !openSide(e.wall) && ground && elev < 0) {
        const at = (p: Point) => ground.at(add(p, mul(e.out, e.outer + 200))) <= elev + 50;
        const n = Math.max(1, Math.round(Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) / 100));
        const pt = (k: number) => ({ x: e.a.x + ((e.b.x - e.a.x) * k) / n, y: e.a.y + ((e.b.y - e.a.y) * k) / n });
        const inside = (p: Point) => sub(p, mul(e.out, e.inner));
        for (let k = 0; k < n; k++) if (at(pt(k)) && at(pt(k + 1))) free.push([inside(pt(k)), inside(pt(k + 1))]);
      }
      return e.inner;
    });
    const kind = rooms.map((r, i): 'none' | 'opa' | 'in' => (r.type === 'luftrum' || r.type === 'ute' ? 'none' : open.has(i) ? 'opa' : 'in'));
    const kindOf = (r: Room | null) => (r ? kind[rooms.indexOf(r)] : 'none');

    // Insidan: innerväggarna delas mellan rummen, ytterväggarna räknas inte. En tjock innervägg räknas 15 cm från varje sida.
    const inside = roomPolygons(floor, (e) => {
      const other = roomAt(rooms, add(e.mid, mul(e.out, e.outer + 80)));
      if (isOuterKind(e.wall.kind) || kindOf(other) === 'opa' || !other) return e.inner;
      return Math.max(0, e.inner - 150);
    });
    // Utsidan: ytterväggarna räknas helt, väggar mellan två inneutrymmen delas
    const outside = roomPolygons(floor, (e, i) => {
      const other = kindOf(roomAt(rooms, add(e.mid, mul(e.out, e.outer + 80))));
      if (kind[i] === 'opa') return other === 'in' ? e.inner : other === 'opa' ? 0 : -e.outer;
      return other === 'in' ? 0 : -e.outer;
    });

    const head = headroom(house, floor, elev);
    const basement = elev < -100;
    const near: Field | null = free.length ? (p) => SUTERRANG - Math.min(...free.map(([a, b]) => projectOnSegment(p, a, b).dist)) : null;
    rooms.forEach((r, i) => {
      if (kind[i] === 'none') return;
      if (kind[i] === 'opa') {
        sum.opa += measure(outside[i], null);
        return;
      }
      sum.bta += measure(outside[i], head);
      const all = measure(inside[i], head);
      if (head) low += measure(inside[i], null) - all;
      const auto = biaReason(r, reached);
      const chosen = r.tag?.areaAs;
      let boa = all;
      let why = auto ?? '';
      if (chosen) {
        boa = chosen === 'boa' ? all : 0;
        why = 'valt för rummet';
      } else if (auto) boa = 0;
      else if (basement) {
        boa = near ? measure(inside[i], both(head, near)) : 0;
        why = near ? 'mer än 6 m från yttervägg mot det fria' : 'källare';
      }
      sum.boa += boa;
      sum.bia += all - boa;
      if (all - boa > 0.05) biaParts.push({ floor: floor.name, room: r.name, area: all - boa, why });
    });

    // Trappan i ett luftrum räknas som golv
    const below = floorBelow(house, floor);
    for (const s of below?.stairs ?? []) {
      const o = stairGeometry(s, floorToFloor(below!)).outline;
      const r = rooms.find((x) => x.type === 'luftrum' && pointInPolygon(s.center, x.outline));
      if (!r) continue;
      const a = Math.abs(polygonArea(o)) / 1e6;
      sum.bta += a;
      if (basement) sum.bia += a;
      else sum.boa += a;
    }
    for (const x of builtBalconies(house)) if (x.floor.id === floor.id) sum.opa += x.area;
    floors.push({ id: floor.id, name: floor.name, ...sum });
  }
  const total = floors.reduce((s, f) => ({ boa: s.boa + f.boa, bia: s.bia + f.bia, bta: s.bta + f.bta, opa: s.opa + f.opa }), { boa: 0, bia: 0, bta: 0, opa: 0 });
  const res = { floors, total, bya: builtArea(house) / 1e6, biaParts, low };
  cache.set(house, res);
  return res;
}

/** Räknas rummet automatiskt som biarea på ett plan ovan mark? (för valet i rummets panel) */
export function autoAreaKind(house: House, floor: Floor, r: Room): 'boa' | 'bia' {
  if ((floorElevations(house).get(floor.id) ?? 0) < -100) return 'bia';
  const rooms = detectRooms(floor);
  const me = rooms.find((x) => x.key === r.key);
  return me && biaReason(me, reachable(floor, rooms)) ? 'bia' : 'boa';
}
