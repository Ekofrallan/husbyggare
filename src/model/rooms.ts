// Hittar rum = slutna ytor i väggnätet.
import { roomTypeInfo } from './defaults';
import {
  add,
  cross,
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

function insetPolygon(corners: Corner[], floor: Floor): Point[] {
  const n = corners.length;
  // Hur långt in från centrumlinjen väggens yta ligger, sett åt vänster i färdriktningen
  const half = (c: Corner, d: Point) => {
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
    const h1 = half(prev, d1);
    const h2 = half(cur, d2);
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

export function detectRooms(floor: Floor): Room[] {
  const rooms: Room[] = [];
  for (const face of traceFaces(floor)) {
    if (face.length < 3) continue;
    const outlineRaw = face.map((c) => c.p);
    if (polygonArea(outlineRaw) <= 1e5) continue; // < 0,1 m² eller ytterkontur
    const innerRaw = insetPolygon(face, floor);
    const innerArea = polygonArea(innerRaw);
    const inner = innerArea > 0 ? removeCollinear(innerRaw) : removeCollinear(outlineRaw);
    const outline = removeCollinear(outlineRaw);
    rooms.push({
      key: '',
      outline,
      inner,
      area: Math.max(innerArea, 0) / 1e6,
      perimeter: polygonPerimeter(inner),
      label: labelPoint(inner),
      name: 'Rum',
      type: 'ovrigt',
      railEdges: railEdgesOf(floor, inner),
      wallIds: [...new Set(face.map((c) => c.wall.id))],
    });
  }
  return finishRooms(floor, rooms);
}

/** Alla slutna ytor i väggnätet (rum har positiv area, ytterkonturen negativ) */
function traceFaces(floor: Floor): Corner[][] {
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

function finishRooms(floor: Floor, rooms: Room[]): Room[] {
  // Koppla etiketter till minsta rummet som innehåller dem
  const bySize = rooms.slice().sort((a, b) => a.area - b.area);
  for (const tag of floor.roomTags) {
    const r = bySize.find((room) => pointInPolygon(tag.at, room.outline));
    if (r && !r.tag) {
      r.tag = tag;
      r.name = tag.name;
      r.type = tag.type;
      if (pointInPolygon(tag.at, r.inner)) r.label = tag.at;
    }
  }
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
