// Hittar rum = slutna ytor i väggnätet.
import { roomTypeInfo } from './defaults';
import {
  add,
  cross,
  dist,
  labelPoint,
  leftNormal,
  lineIntersection,
  mul,
  normalize,
  pointInPolygon,
  pointKey,
  polygonArea,
  polygonPerimeter,
  projectOnSegment,
  removeCollinear,
  sub,
} from './geometry';
import type { Floor, Point, RoomTag, RoomType, Wall } from './types';
import { wallHalves } from './wallshift';
import { wallDir } from './ops';
import { floorToFloor, stairGeometry } from './levels';

export interface Room {
  /** Rumsetikettens id om den finns, annars ett beräknat id */
  key: string;
  /** Polygon längs väggarnas centrumlinje */
  outline: Point[];
  /** Polygon längs väggarnas insida – det man faktiskt har som golv */
  inner: Point[];
  /** Golvarea i m² (insida väggar) */
  area: number;
  /** Omkrets insida, mm */
  perimeter: number;
  label: Point;
  name: string;
  type: RoomType;
  tag?: RoomTag;
  /** För varje kant i inner: ligger den mot ett räcke (inte en riktig vägg)? */
  railEdges?: boolean[];
  /** Väggarna runt rummet (för att känna igen samma rum när väggar flyttas) */
  wallIds?: string[];
  /** För varje kant i inner: ligger den mot en zongräns (rummet fortsätter på andra sidan, ingen vägg)? */
  zoneEdges?: boolean[];
}

interface HalfEdge {
  to: string;
  wall: Wall;
  ang: number;
}

interface Corner {
  p: Point;
  /** Väggen från denna punkt till nästa */
  wall: Wall;
}

function insetPolygon(corners: Corner[], floor: Floor, zoneIds?: Set<string>, offs?: number[]): Point[] {
  const n = corners.length;
  // Hur långt in från centrumlinjen väggens yta ligger, sett åt vänster i färdriktningen
  const half = (c: Corner, d: Point) => {
    if (zoneIds?.has(c.wall.id)) return 0; // en zongräns har ingen tjocklek
    const hv = wallHalves(floor, c.wall);
    const u = wallDir(c.wall);
    return d.x * u.x + d.y * u.y > 0 ? hv.left : hv.right;
  };
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const prev = corners[(i - 1 + n) % n];
    const cur = corners[i];
    const next = corners[(i + 1) % n];
    const d1 = normalize(sub(cur.p, prev.p));
    const d2 = normalize(sub(next.p, cur.p));
    const n1 = leftNormal(d1);
    const n2 = leftNormal(d2);
    const h1 = offs ? offs[(i - 1 + n) % n] : half(prev, d1);
    const h2 = offs ? offs[i] : half(cur, d2);
    const p1 = add(prev.p, mul(n1, h1));
    const p2 = add(cur.p, mul(n2, h2));
    const x = Math.abs(cross(d1, d2)) < 1e-6 ? null : lineIntersection(p1, d1, p2, d2);
    if (!x && Math.abs(h1 - h2) > 1 && d1.x * d2.x + d1.y * d2.y > 0) {
      // Raka skarven mellan en tjock och en tunn vägg: ett litet trappsteg i stället för en sned kant
      out.push(add(cur.p, mul(n1, h1)), add(cur.p, mul(n2, h2)));
      continue;
    }
    out.push(x ?? add(cur.p, mul(n2, h2)));
  }
  return out;
}

/** En väggbit runt ett rum, från a till b längs väggens centrumlinje */
export interface RoomEdge {
  wall: Wall;
  a: Point;
  b: Point;
  mid: Point;
  /** Riktning ut från rummet */
  out: Point;
  /** Avstånd från linjen till väggens yta i rummet och på andra sidan (mm) */
  inner: number;
  outer: number;
}

/**
 * Rummens polygoner (samma ordning som detectRooms) med kanterna lagda där `off` säger: så många mm in i
 * rummet från väggens centrumlinje (negativt = utåt). Zongränser ligger alltid mitt i.
 */
export function roomPolygons(floor: Floor, off: (e: RoomEdge, room: number) => number): Point[][] {
  const segs = zoneSegments(floor);
  const zoneIds = new Set(segs.map((s) => s.id));
  const out: Point[][] = [];
  for (const face of traceFaces(segs.length ? floorWithZones(floor, segs) : floor)) {
    if (face.length < 3 || polygonArea(face.map((c) => c.p)) <= 1e5) continue; // samma villkor som i detectRooms
    const room = out.length;
    const offs = face.map((c, i) => {
      if (zoneIds.has(c.wall.id)) return 0;
      const b = face[(i + 1) % face.length].p;
      const d = normalize(sub(b, c.p));
      const u = wallDir(c.wall);
      const hv = wallHalves(floor, c.wall);
      const same = d.x * u.x + d.y * u.y > 0;
      const e = { wall: c.wall, a: c.p, b, mid: { x: (c.p.x + b.x) / 2, y: (c.p.y + b.y) / 2 }, out: mul(leftNormal(d), -1) };
      return off({ ...e, inner: same ? hv.left : hv.right, outer: same ? hv.right : hv.left }, room);
    });
    out.push(insetPolygon(face, floor, zoneIds, offs));
  }
  return out;
}

/**
 * Husets ytterkonturer (utsidan av ytterväggarna), en polygon per sammanhängande byggnadskropp,
 * moturs med positiv area. Används för grund, tak och mängdberäkning.
 */
export function outerContours(floor: Floor): Point[][] {
  const all = traceFaces(floor)
    .filter((f) => f.length >= 3 && polygonArea(f.map((c) => c.p)) < -1e5)
    .map((f) => removeCollinear(insetPolygon(f, floor)).reverse());
  // Väggringar som ligger inuti en annan kontur (t.ex. runt en innergård) är inte egna byggnader
  return all.filter((c) => !all.some((o) => o !== c && polygonArea(o) > polygonArea(c) && c.every((p) => pointInPolygon(p, o))));
}

/**
 * Husets fotavtryck: ytterkonturer plus hål för innergårdar (rum av typen "Innergård / ute").
 * Hålen ligger vid väggarnas gårdssida.
 */
export function buildingFootprint(floor: Floor): { outer: Point[][]; holes: Point[][] } {
  return {
    outer: outerContours(floor),
    holes: detectRooms(floor)
      .filter((r) => r.type === 'ute')
      .map((r) => r.inner),
  };
}

function railEdgesOf(floor: Floor, inner: Point[]): boolean[] | undefined {
  const rails = floor.walls.filter((w) => w.kind === 'racke');
  if (!rails.length) return undefined;
  return inner.map((a, i) => {
    const b = inner[(i + 1) % inner.length];
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return rails.some((w) => {
      const pr = projectOnSegment(m, w.a, w.b);
      return pr.t > 0 && pr.t < 1 && pr.dist <= w.thickness / 2 + 30;
    });
  });
}

/** Rum där man kan gå (inte luftrum eller ute) */
export const isFloorRoom = (r: Room) => r.type !== 'luftrum' && r.type !== 'ute' && r.type !== 'carport';

/**
 * Zongränserna med ändarna fästa på väggarnas centrumlinje (eller på en annan zongräns), så att de
 * delar rummet. Gränser som inte når fram till något hänger fritt och delar inget.
 */
export function zoneSegments(floor: Floor): { id: string; a: Point; b: Point }[] {
  const zs = (floor.zones ?? []).filter((z) => dist(z.a, z.b) > 100);
  if (!zs.length) return [];
  const walls = floor.walls.filter((w) => dist(w.a, w.b) >= 1);
  const onWall = (p: Point): Point | null => {
    for (const w of walls) for (const e of [w.a, w.b]) if (dist(p, e) < 60) return e;
    let best: Point | null = null;
    let bd = Infinity;
    for (const w of walls) {
      const pr = projectOnSegment(p, w.a, w.b);
      if (pr.t > 0 && pr.t < 1 && pr.dist <= w.thickness / 2 + 60 && pr.dist < bd) {
        bd = pr.dist;
        best = pr.point;
      }
    }
    return best;
  };
  const segs = zs.map((z) => ({ id: z.id, a: onWall(z.a), b: onWall(z.b), ra: z.a, rb: z.b }));
  // Ändar som inte sitter på en vägg kan sitta på en annan zongräns
  const onZone = (p: Point, self: string): Point | null => {
    for (const s of segs) {
      if (s.id === self || !s.a || !s.b) continue;
      const pr = projectOnSegment(p, s.a, s.b);
      if (pr.dist < 60) return pr.point;
    }
    return null;
  };
  for (let k = 0; k < 2; k++)
    for (const s of segs) {
      if (!s.a) s.a = onZone(s.ra, s.id);
      if (!s.b) s.b = onZone(s.rb, s.id);
    }
  return segs.map((s) => ({ id: s.id, a: s.a ?? s.ra, b: s.b ?? s.rb }));
}

/** Våningen med väggarna delade där zongränser sitter fast och zongränserna som tunna "väggar" (bara för att hitta rummen) */
function floorWithZones(floor: Floor, segs: { id: string; a: Point; b: Point }[]): Floor {
  const pts = segs.flatMap((s) => [s.a, s.b]);
  const split = <T extends { a: Point; b: Point }>(w: T): T[] => {
    const cuts = pts
      .map((p) => projectOnSegment(p, w.a, w.b))
      .filter((pr) => pr.t > 1e-6 && pr.t < 1 - 1e-6 && pr.dist < 1 && dist(pr.point, w.a) >= 1 && dist(pr.point, w.b) >= 1)
      .sort((x, y) => x.t - y.t);
    if (!cuts.length) return [w];
    const out: T[] = [];
    let prev = w.a;
    for (const c of cuts) {
      if (dist(c.point, prev) < 1) continue;
      out.push({ ...w, a: prev, b: c.point });
      prev = c.point;
    }
    out.push({ ...w, a: prev, b: w.b });
    return out;
  };
  const zoneWalls: Wall[] = segs.flatMap((s) =>
    split({ id: s.id, a: s.a, b: s.b, kind: 'innervagg' as const, thickness: 0, height: 0, bearing: false }),
  );
  return { ...floor, walls: [...floor.walls.flatMap(split), ...zoneWalls] };
}

function zoneEdgesOf(segs: { a: Point; b: Point }[], inner: Point[]): boolean[] | undefined {
  if (!segs.length) return undefined;
  const edges = inner.map((a, i) => {
    const b = inner[(i + 1) % inner.length];
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return segs.some((s) => {
      const pr = projectOnSegment(m, s.a, s.b);
      return pr.t > 0 && pr.t < 1 && pr.dist < 30;
    });
  });
  return edges.some((e) => e) ? edges : undefined;
}

export function detectRooms(floor: Floor): Room[] {
  const rooms: Room[] = [];
  const segs = zoneSegments(floor);
  const zoneIds = new Set(segs.map((s) => s.id));
  const traced = segs.length ? floorWithZones(floor, segs) : floor;
  for (const face of traceFaces(traced)) {
    if (face.length < 3) continue;
    const outlineRaw = face.map((c) => c.p);
    if (polygonArea(outlineRaw) <= 1e5) continue; // < 0,1 m² eller ytterkontur
    const innerRaw = insetPolygon(face, floor, zoneIds);
    const innerArea = polygonArea(innerRaw);
    const inner = innerArea > 0 ? removeCollinear(innerRaw) : removeCollinear(outlineRaw);
    const outline = removeCollinear(outlineRaw);
    const zoneEdges = zoneEdgesOf(segs, inner);
    // Omkretsen räknas bara längs riktiga väggar (används t.ex. för kakel och målning)
    const perimeter = zoneEdges
      ? inner.reduce((s, p, i) => (zoneEdges[i] ? s : s + dist(p, inner[(i + 1) % inner.length])), 0)
      : polygonPerimeter(inner);
    rooms.push({
      key: '',
      outline,
      inner,
      area: Math.max(innerArea, 0) / 1e6,
      perimeter,
      label: labelPoint(inner),
      name: 'Rum',
      type: 'ovrigt',
      railEdges: railEdgesOf(floor, inner),
      wallIds: [...new Set(face.map((c) => c.wall.id))],
      zoneEdges,
    });
  }
  return finishRooms(floor, rooms);
}

/** Alla slutna ytor i väggnätet (rum har positiv area, ytterkonturen negativ) */
export function traceFaces(floor: Floor): Corner[][] {
  const nodes = new Map<string, { p: Point; adj: HalfEdge[] }>();
  const node = (p: Point) => {
    const k = pointKey(p);
    if (!nodes.has(k)) nodes.set(k, { p, adj: [] });
    return k;
  };
  for (const w of floor.walls) {
    const ka = node(w.a);
    const kb = node(w.b);
    if (ka === kb) continue;
    nodes.get(ka)!.adj.push({ to: kb, wall: w, ang: Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x) });
    nodes.get(kb)!.adj.push({ to: ka, wall: w, ang: Math.atan2(w.a.y - w.b.y, w.a.x - w.b.x) });
  }
  for (const n of nodes.values()) n.adj.sort((x, y) => x.ang - y.ang);

  // Gå runt varje yta genom att alltid svänga till närmaste kant medurs
  const visited = new Set<string>();
  const faces: Corner[][] = [];
  for (const [u, nu] of nodes) {
    for (const e of nu.adj) {
      if (visited.has(`${u}>${e.to}>${e.wall.id}`)) continue;
      const face: Corner[] = [];
      let cu = u;
      let ce = e;
      for (let guard = 0; guard < 10000; guard++) {
        const k = `${cu}>${ce.to}>${ce.wall.id}`;
        if (visited.has(k)) break;
        visited.add(k);
        face.push({ p: nodes.get(cu)!.p, wall: ce.wall });
        const v = nodes.get(ce.to)!;
        const idx = v.adj.findIndex((a) => a.to === cu && a.wall.id === ce.wall.id);
        const next = v.adj[(idx - 1 + v.adj.length) % v.adj.length];
        cu = ce.to;
        ce = next;
      }
      faces.push(face);
    }
  }

  const out: Corner[][] = [];
  for (const raw of faces) {
    // Ta bort "spikar" (väggar som sticker in i rummet och tar slut)
    const face = raw.slice();
    let changed = true;
    while (changed && face.length > 2) {
      changed = false;
      for (let i = 0; i < face.length; i++) {
        const n = face.length;
        const prev = face[(i - 1 + n) % n];
        const next = face[(i + 1) % n];
        if (pointKey(prev.p) === pointKey(next.p)) {
          const a = (i - 1 + n) % n;
          const idx = [a, i].sort((x, y) => y - x);
          for (const ix of idx) face.splice(ix, 1);
          changed = true;
          break;
        }
      }
    }
    out.push(face);
  }
  return out;
}

/** Avstånd från punkten till polygonens kant */
function edgeDist(p: Point, poly: Point[]) {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, projectOnSegment(p, poly[i], poly[(i + 1) % poly.length]).dist);
  return d;
}

/**
 * En plats för rumsetiketten som inte ligger på en trappa: den punkt i rummet som har längst
 * till både väggarna och trapporna (ungefär), sökt i ett rutnät.
 */
function labelBesideStairs(inner: Point[], stairs: Point[][], fallback: Point): Point {
  const xs = inner.map((p) => p.x);
  const ys = inner.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const step = Math.max(100, Math.max(x1 - x0, y1 - y0) / 30);
  let best = fallback;
  let bestD = -1;
  for (let x = x0 + step / 2; x < x1; x += step)
    for (let y = y0 + step / 2; y < y1; y += step) {
      const p = { x, y };
      if (!pointInPolygon(p, inner) || stairs.some((s) => pointInPolygon(p, s))) continue;
      const d = Math.min(edgeDist(p, inner), ...stairs.map((s) => edgeDist(p, s)));
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
  return best;
}

function finishRooms(floor: Floor, rooms: Room[]): Room[] {
  const stairs = (floor.stairs ?? []).map((s) => stairGeometry(s, floorToFloor(floor)).outline);
  const onStair = (p: Point) => stairs.some((s) => pointInPolygon(p, s));
  // Koppla etiketter till minsta rummet som innehåller dem
  const bySize = rooms.slice().sort((a, b) => a.area - b.area);
  for (const tag of floor.roomTags) {
    const r = bySize.find((room) => pointInPolygon(tag.at, room.outline));
    if (r && !r.tag) {
      r.tag = tag;
      r.name = tag.name;
      r.type = tag.type;
      if (pointInPolygon(tag.at, r.inner) && !onStair(tag.at)) r.label = tag.at;
    }
  }
  // Rumsetiketten ska inte hamna ovanpå en trappa
  for (const r of rooms) if (onStair(r.label)) r.label = labelBesideStairs(r.inner, stairs, r.label);
  for (const r of rooms) {
    r.key = r.tag ? r.tag.id : `auto_${pointKey(r.label)}`;
    if (!r.tag) r.name = roomTypeInfo(r.type).label;
  }
  return rooms;
}

/** Det minsta rummet som innehåller punkten */
export function roomAt(rooms: Room[], p: Point): Room | null {
  let best: Room | null = null;
  for (const r of rooms) if (pointInPolygon(p, r.outline) && (!best || r.area < best.area)) best = r;
  return best;
}
