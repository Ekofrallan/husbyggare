// Markera flera saker på en gång: väggar, möbler, trappor, zongränser, uppfarter och grunder.
//
// Dörrar och fönster följer med sina väggar, rumsetiketter följer med när alla väggar runt rummet är
// markerade, och zongränser följer med väggarna (followZones i store). Allt här är rena funktioner.
import { add, pointInPolygon, projectOnSegment, roundPoint, samePoint, sub } from './geometry';
import { furnCorners } from './furniture';
import { normalizeFloor, newId } from './ops';
import { detectRooms, type Room } from './rooms';
import { stairGeometry } from './levels';
import type { ElDevice, Floor, Foundation, Furniture, Opening, Paving, Point, RoomTag, Stair, Wall, ZoneLine } from './types';

export type MultiKind = 'wall' | 'furniture' | 'stair' | 'zone' | 'paving' | 'foundation';
export interface MultiItem {
  kind: MultiKind;
  id: string;
}

export const itemKey = (i: MultiItem) => `${i.kind}:${i.id}`;

/** Lägg till saker som inte redan är med, eller ta bort dem om alla redan är med */
export function toggleItems(cur: MultiItem[], add_: MultiItem[]): MultiItem[] {
  const keys = new Set(cur.map(itemKey));
  if (add_.length && add_.every((i) => keys.has(itemKey(i)))) {
    const rm = new Set(add_.map(itemKey));
    return cur.filter((i) => !rm.has(itemKey(i)));
  }
  return [...cur, ...add_.filter((i) => !keys.has(itemKey(i)))];
}

export function addItems(cur: MultiItem[], add_: MultiItem[]): MultiItem[] {
  const keys = new Set(cur.map(itemKey));
  return [...cur, ...add_.filter((i) => !keys.has(itemKey(i)))];
}

/** Ta bort saker som inte längre finns på våningen */
export function validItems(floor: Floor, items: MultiItem[]): MultiItem[] {
  const ids: Record<MultiKind, Set<string>> = {
    wall: new Set(floor.walls.map((x) => x.id)),
    furniture: new Set((floor.furniture ?? []).map((x) => x.id)),
    stair: new Set((floor.stairs ?? []).map((x) => x.id)),
    zone: new Set((floor.zones ?? []).map((x) => x.id)),
    paving: new Set((floor.paving ?? []).map((x) => x.id)),
    foundation: new Set((floor.foundations ?? []).map((x) => x.id)),
  };
  return items.filter((i) => ids[i.kind].has(i.id));
}

const idsOf = (items: MultiItem[], kind: MultiKind) => new Set(items.filter((i) => i.kind === kind).map((i) => i.id));

/** Rummen vars alla väggar är markerade – de flyttas som hela rum (med etikett och elpunkter) */
export function wholeRooms(floor: Floor, items: MultiItem[], rooms: Room[] = detectRooms(floor)): Room[] {
  const walls = idsOf(items, 'wall');
  if (!walls.size) return [];
  // wallIds innehåller också zongränser – de räknas inte (de följer med väggarna)
  const real = new Set(floor.walls.map((w) => w.id));
  return rooms.filter((r) => {
    const ids = (r.wallIds ?? []).filter((id) => real.has(id));
    return ids.length > 0 && ids.every((id) => walls.has(id));
  });
}

/** Allt i ett rum: väggarna runt det och möbler och trappor som står i det */
export function roomItems(floor: Floor, room: Room): MultiItem[] {
  const out: MultiItem[] = (room.wallIds ?? []).map((id) => ({ kind: 'wall' as const, id }));
  for (const f of floor.furniture ?? []) if (pointInPolygon(f.center, room.outline)) out.push({ kind: 'furniture', id: f.id });
  for (const s of floor.stairs ?? []) if (pointInPolygon(s.center, room.outline)) out.push({ kind: 'stair', id: s.id });
  return out;
}

/** Allt på våningen */
export function allItems(floor: Floor): MultiItem[] {
  return [
    ...floor.walls.map((x) => ({ kind: 'wall' as const, id: x.id })),
    ...(floor.furniture ?? []).map((x) => ({ kind: 'furniture' as const, id: x.id })),
    ...(floor.stairs ?? []).map((x) => ({ kind: 'stair' as const, id: x.id })),
    ...(floor.zones ?? []).map((x) => ({ kind: 'zone' as const, id: x.id })),
    ...(floor.paving ?? []).map((x) => ({ kind: 'paving' as const, id: x.id })),
    ...(floor.foundations ?? []).map((x) => ({ kind: 'foundation' as const, id: x.id })),
  ];
}

/** Det som ligger helt inne i rutan a–b */
export function itemsInBox(floor: Floor, a: Point, b: Point): MultiItem[] {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  const inside = (p: Point) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
  const out: MultiItem[] = [];
  for (const w of floor.walls) if (inside(w.a) && inside(w.b)) out.push({ kind: 'wall', id: w.id });
  for (const f of floor.furniture ?? []) if (inside(f.center)) out.push({ kind: 'furniture', id: f.id });
  for (const s of floor.stairs ?? []) if (inside(s.center)) out.push({ kind: 'stair', id: s.id });
  for (const z of floor.zones ?? []) if (inside(z.a) && inside(z.b)) out.push({ kind: 'zone', id: z.id });
  for (const p of floor.paving ?? []) if (p.pts.every(inside)) out.push({ kind: 'paving', id: p.id });
  for (const f of floor.foundations ?? []) if (inside(f.a) && inside(f.b)) out.push({ kind: 'foundation', id: f.id });
  return out;
}

/** Alla punkter som hör till markeringen (för mittpunkt och ram) */
export function itemPoints(floor: Floor, items: MultiItem[], f2f = 2800): Point[] {
  const pts: Point[] = [];
  const s = (k: MultiKind) => idsOf(items, k);
  const walls = s('wall');
  for (const w of floor.walls) if (walls.has(w.id)) pts.push(w.a, w.b);
  const furn = s('furniture');
  for (const f of floor.furniture ?? []) if (furn.has(f.id)) pts.push(...furnCorners(f));
  const stairs = s('stair');
  for (const st of floor.stairs ?? []) if (stairs.has(st.id)) pts.push(...stairGeometry(st, f2f).corners);
  const zones = s('zone');
  for (const z of floor.zones ?? []) if (zones.has(z.id)) pts.push(z.a, z.b);
  const pav = s('paving');
  for (const p of floor.paving ?? []) if (pav.has(p.id)) pts.push(...p.pts);
  const fnd = s('foundation');
  for (const f of floor.foundations ?? []) if (fnd.has(f.id)) pts.push(f.a, f.b);
  return pts;
}

export function itemsBox(floor: Floor, items: MultiItem[], f2f?: number) {
  const pts = itemPoints(floor, items, f2f);
  if (!pts.length) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Mitten av markeringen, avrundad till 10 mm (vridning och spegling sker kring den) */
export function itemsCenter(floor: Floor, items: MultiItem[]): Point | null {
  const b = itemsBox(floor, items);
  if (!b) return null;
  return { x: Math.round((b.x0 + b.x1) / 20) * 10, y: Math.round((b.y0 + b.y1) / 20) * 10 };
}

/** Hur saker ska flyttas: flytt (dx, dy), vridning (grader medsols på skärmen) eller spegling */
export type Xform =
  | { kind: 'move'; d: Point }
  | { kind: 'rotate'; c: Point; deg: number }
  | { kind: 'mirror'; c: Point; axis: 'x' | 'y' };

const norm360 = (a: number) => Math.round(((a % 360) + 360) % 360 * 1000) / 1000;

function pointFn(x: Xform): (p: Point) => Point {
  if (x.kind === 'move') return (p) => add(p, x.d);
  if (x.kind === 'rotate') {
    const r = (x.deg * Math.PI) / 180;
    const c = Math.cos(r);
    const s = Math.sin(r);
    const k = (v: number) => Math.round(v * 1e6) / 1e6;
    return (p) => {
      const v = sub(p, x.c);
      return { x: x.c.x + k(v.x * c - v.y * s), y: x.c.y + k(v.x * s + v.y * c) };
    };
  }
  // axis 'x' = vänster–höger (x speglas kring en lodrät linje), 'y' = upp–ner
  return (p) => (x.axis === 'x' ? { x: 2 * x.c.x - p.x, y: p.y } : { x: p.x, y: 2 * x.c.y - p.y });
}

/** En riktning (vektor) genom samma flytt, utan förflyttning */
function vecFn(x: Xform): (v: Point) => Point {
  if (x.kind === 'move') return (v) => v;
  const f = pointFn({ ...x, c: { x: 0, y: 0 } } as Xform);
  return f;
}

/** Ny vinkel för en möbel (lokal y = framåt) */
function furnRot(x: Xform, r: number): number {
  if (x.kind === 'move') return r;
  if (x.kind === 'rotate') return norm360(r + x.deg);
  return norm360(x.axis === 'x' ? -r : 180 - r);
}

/** Ny riktning för en trappa (vinkel för gångriktningen uppåt) */
function dirRot(x: Xform, r: number): number {
  if (x.kind === 'move') return r;
  if (x.kind === 'rotate') return norm360(r + x.deg);
  return norm360(x.axis === 'x' ? 180 - r : -r);
}

const nearWalls = (p: Point, walls: Wall[], tol: number) => walls.some((w) => projectOnSegment(p, w.a, w.b).dist <= w.thickness / 2 + tol);

/**
 * Flytta, vrid eller spegla markeringen. Grannväggar som sitter ihop med de markerade väggarna töjs
 * med (som när man drar i ett hörn). Med normalize = false (under ett drag) städas väggnätet inte.
 * Returnerar den nya våningen och markeringen (väggarnas id kan ändras när väggnätet städas).
 */
export function transformItems(
  floor: Floor,
  items: MultiItem[],
  x: Xform,
  normalize = true,
  /** Hela våningen flyttas: all el följer med, även lampor ute i trädgården */
  whole = false,
): { floor: Floor; items: MultiItem[] } {
  const P = pointFn(x);
  const V = vecFn(x);
  const mirror = x.kind === 'mirror';
  const wallIds = idsOf(items, 'wall');
  const selWalls = floor.walls.filter((w) => wallIds.has(w.id));
  const nodes: Point[] = [];
  for (const w of selWalls) for (const p of [w.a, w.b]) if (!nodes.some((n) => samePoint(n, p))) nodes.push(p);
  const PR = (p: Point) => roundPoint(P(p));
  const mapNode = (p: Point) => (nodes.some((n) => samePoint(n, p)) ? PR(p) : p);

  // Hela rum flyttas med etikett och egna elpunkter
  const rooms = wholeRooms(floor, items);
  const inMovedRoom = (p: Point) => rooms.some((r) => pointInPolygon(p, r.outline));
  // Etiketter i hela rum – och alla etiketter när hela våningens väggar är markerade
  const allWalls = floor.walls.length > 0 && floor.walls.every((w) => wallIds.has(w.id));
  const tagIds = new Set(floor.roomTags.filter((t) => allWalls || inMovedRoom(t.at)).map((t) => t.id));
  // Zongränser: markerade, eller med båda ändarna på markerade väggar
  const onSel = (p: Point) => selWalls.some((w) => projectOnSegment(p, w.a, w.b).dist <= 2);
  const zoneIds = idsOf(items, 'zone');
  const elMoves = (p: Point) => whole || inMovedRoom(p) || (selWalls.length > 0 && nearWalls(p, selWalls, 120));

  const furn = idsOf(items, 'furniture');
  const stairs = idsOf(items, 'stair');
  const pav = idsOf(items, 'paving');
  const fnd = idsOf(items, 'foundation');
  const quarter = x.kind !== 'rotate' || Math.abs(x.deg % 90) < 1e-6;

  let f: Floor = {
    ...floor,
    walls: floor.walls.map((w) => {
      const moved = wallIds.has(w.id);
      const a = moved ? PR(w.a) : mapNode(w.a);
      const b = moved ? PR(w.b) : mapNode(w.b);
      if (a === w.a && b === w.b) return w;
      const nw: Wall = { ...w, a, b };
      // Speglad vägg: vänster och höger sida byter plats
      if (moved && mirror && w.paint) nw.paint = { left: w.paint.right, right: w.paint.left };
      return nw;
    }),
    openings: mirror
      ? floor.openings.map((o): Opening => (wallIds.has(o.wallId) ? { ...o, swing: (o.swing === 1 ? -1 : 1) as 1 | -1 } : o))
      : floor.openings,
    breaks: floor.breaks?.map(mapNode),
    roomTags: floor.roomTags.map((t): RoomTag => (tagIds.has(t.id) ? { ...t, at: P(t.at) } : t)),
    furniture: floor.furniture?.map((fu): Furniture => (furn.has(fu.id) ? { ...fu, center: P(fu.center), rotation: furnRot(x, fu.rotation) } : fu)),
    stairs: floor.stairs?.map((s): Stair => {
      if (!stairs.has(s.id)) return s;
      const ns: Stair = { ...s, center: P(s.center), rotation: dirRot(x, s.rotation) };
      if (mirror) ns.turn = s.turn === 'hoger' ? 'vanster' : 'hoger';
      return ns;
    }),
    zones: floor.zones?.map((z): ZoneLine => (zoneIds.has(z.id) || (onSel(z.a) && onSel(z.b)) ? { ...z, a: PR(z.a), b: PR(z.b) } : z)),
    paving: floor.paving?.map((p): Paving => (pav.has(p.id) ? { ...p, pts: p.pts.map(P) } : p)),
    foundations: floor.foundations?.map((g): Foundation => {
      if (!fnd.has(g.id)) return g;
      if (quarter) return { ...g, a: P(g.a), b: P(g.b) };
      // Grunden är alltid rät mot rutnätet: bara mitten flyttas vid sneda vridningar
      const c = { x: (g.a.x + g.b.x) / 2, y: (g.a.y + g.b.y) / 2 };
      const d = sub(P(c), c);
      return { ...g, a: add(g.a, d), b: add(g.b, d) };
    }),
  };
  if (floor.el && (rooms.length || selWalls.length || whole)) {
    const moveDev = (dv: ElDevice): ElDevice => {
      if (!elMoves(dv.at)) return dv;
      const nd: ElDevice = { ...dv, at: P(dv.at) };
      if (dv.along) nd.along = V(dv.along);
      if (dv.n) nd.n = V(dv.n);
      return nd;
    };
    f = {
      ...f,
      el: {
        ...floor.el,
        added: floor.el.added?.map(moveDev),
        removed: floor.el.removed?.map((r) => (elMoves(r.at) ? { ...r, at: P(r.at) } : r)),
      },
    };
  }
  if (!normalize) return { floor: f, items };
  const segs = selWalls.map((w) => ({ a: PR(w.a), b: PR(w.b) }));
  const n = normalizeFloor(f);
  return { floor: n, items: [...wallsOnSegs(n, segs), ...validItems(n, items.filter((i) => i.kind !== 'wall'))] };
}

/**
 * Väggarnas id kan ändras när väggnätet städas (väggar delas där andra ansluter, eller slås ihop):
 * markera de väggar som ligger längs de flyttade eller inklistrade väggarna.
 */
function wallsOnSegs(f: Floor, segs: { a: Point; b: Point }[]): MultiItem[] {
  const on = (p: Point, s: { a: Point; b: Point }) => projectOnSegment(p, s.a, s.b).dist <= 2;
  return f.walls.filter((w) => segs.some((s) => on(w.a, s) && on(w.b, s))).map((w) => ({ kind: 'wall' as const, id: w.id }));
}

/** Ta bort allt som är markerat (dörrar och fönster i väggarna försvinner med) */
export function deleteItems(floor: Floor, items: MultiItem[]): Floor {
  const s = (k: MultiKind) => idsOf(items, k);
  const walls = s('wall');
  const furn = s('furniture');
  const stairs = s('stair');
  const zones = s('zone');
  const pav = s('paving');
  const fnd = s('foundation');
  return normalizeFloor({
    ...floor,
    walls: floor.walls.filter((w) => !walls.has(w.id)),
    openings: floor.openings.filter((o) => !walls.has(o.wallId)),
    furniture: floor.furniture?.filter((x) => !furn.has(x.id)),
    stairs: floor.stairs?.filter((x) => !stairs.has(x.id)),
    zones: floor.zones?.filter((x) => !zones.has(x.id)),
    paving: floor.paving?.filter((x) => !pav.has(x.id)),
    foundations: floor.foundations?.filter((x) => !fnd.has(x.id)),
  });
}

/** En kopia av markeringen som kan klistras in, även på en annan våning */
export interface MultiClip {
  floorId: string;
  walls: Wall[];
  openings: Opening[];
  roomTags: RoomTag[];
  furniture: Furniture[];
  stairs: Stair[];
  zones: ZoneLine[];
  paving: Paving[];
  foundations: Foundation[];
}

export function copyItems(floor: Floor, items: MultiItem[]): MultiClip | null {
  const s = (k: MultiKind) => idsOf(items, k);
  const walls = floor.walls.filter((w) => s('wall').has(w.id));
  const rooms = wholeRooms(floor, items);
  const tagIds = new Set(floor.roomTags.filter((t) => rooms.some((r) => pointInPolygon(t.at, r.outline))).map((t) => t.id));
  // Zongränser som sitter mellan de kopierade väggarna följer med
  const onWalls = (p: Point) => walls.some((w) => projectOnSegment(p, w.a, w.b).dist <= 2);
  const zoneIds = s('zone');
  const clip: MultiClip = {
    floorId: floor.id,
    walls,
    openings: floor.openings.filter((o) => walls.some((w) => w.id === o.wallId)),
    roomTags: floor.roomTags.filter((t) => tagIds.has(t.id)),
    furniture: (floor.furniture ?? []).filter((x) => s('furniture').has(x.id)),
    stairs: (floor.stairs ?? []).filter((x) => s('stair').has(x.id)),
    zones: (floor.zones ?? []).filter((z) => zoneIds.has(z.id) || (onWalls(z.a) && onWalls(z.b))),
    paving: (floor.paving ?? []).filter((x) => s('paving').has(x.id)),
    foundations: (floor.foundations ?? []).filter((x) => s('foundation').has(x.id)),
  };
  const n = clip.walls.length + clip.furniture.length + clip.stairs.length + clip.zones.length + clip.paving.length + clip.foundations.length;
  return n ? clip : null;
}

/** Klistra in en kopia förskjuten med d. Returnerar våningen och de nya sakerna (markeras). */
export function pasteClip(floor: Floor, clip: MultiClip, d: Point): { floor: Floor; items: MultiItem[] } {
  const P = (p: Point) => roundPoint(add(p, d));
  const wallId = new Map<string, string>();
  const walls = clip.walls.map((w) => {
    const id = newId('w');
    wallId.set(w.id, id);
    return { ...w, id, a: P(w.a), b: P(w.b) };
  });
  const openings = clip.openings.map((o) => ({ ...o, id: newId('o'), wallId: wallId.get(o.wallId)! }));
  const furniture = clip.furniture.map((x) => ({ ...x, id: newId('m'), center: P(x.center) }));
  const stairs = clip.stairs.map((x) => ({ ...x, id: newId('t'), center: P(x.center) }));
  const zones = clip.zones.map((x) => ({ ...x, id: newId('z'), a: P(x.a), b: P(x.b) }));
  const paving = clip.paving.map((x) => ({ ...x, id: newId('p'), pts: x.pts.map(P) }));
  const foundations = clip.foundations.map((x) => ({ ...x, id: newId('g'), a: P(x.a), b: P(x.b) }));
  const roomTags = clip.roomTags.map((t) => ({ ...t, id: newId('r'), at: P(t.at) }));
  let f: Floor = {
    ...floor,
    walls: [...floor.walls, ...walls],
    openings: [...floor.openings, ...openings],
    roomTags: [...floor.roomTags, ...roomTags],
    furniture: furniture.length ? [...(floor.furniture ?? []), ...furniture] : floor.furniture,
    stairs: stairs.length ? [...(floor.stairs ?? []), ...stairs] : floor.stairs,
    zones: zones.length ? [...(floor.zones ?? []), ...zones] : floor.zones,
    paving: paving.length ? [...(floor.paving ?? []), ...paving] : floor.paving,
    foundations: foundations.length ? [...(floor.foundations ?? []), ...foundations] : floor.foundations,
  };
  f = normalizeFloor(f);
  const items: MultiItem[] = [
    ...wallsOnSegs(f, walls),
    ...furniture.map((x) => ({ kind: 'furniture' as const, id: x.id })),
    ...stairs.map((x) => ({ kind: 'stair' as const, id: x.id })),
    ...zones.map((x) => ({ kind: 'zone' as const, id: x.id })),
    ...paving.map((x) => ({ kind: 'paving' as const, id: x.id })),
    ...foundations.map((x) => ({ kind: 'foundation' as const, id: x.id })),
  ];
  return { floor: f, items: validItems(f, items) };
}

/** Kort beskrivning, t.ex. "8 väggar, 3 möbler" */
export function describeItems(items: MultiItem[]): string {
  const n = (k: MultiKind) => items.filter((i) => i.kind === k).length;
  const parts: string[] = [];
  const add_ = (k: MultiKind, one: string, many: string) => {
    const c = n(k);
    if (c) parts.push(`${c} ${c === 1 ? one : many}`);
  };
  add_('wall', 'vägg', 'väggar');
  add_('furniture', 'möbel', 'möbler');
  add_('stair', 'trappa', 'trappor');
  add_('zone', 'zongräns', 'zongränser');
  add_('paving', 'uppfart', 'uppfarter');
  add_('foundation', 'grund', 'grunder');
  return parts.join(', ') || 'inget';
}
