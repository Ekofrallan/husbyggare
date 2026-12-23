// Rena funktioner som tar en våning och returnerar en ny. Inga sidoeffekter.
import { defaultSlideModel, MIN_WALL, OPENING_PRESETS, STAIR_PRESET, WALL_PRESETS } from './defaults';
import {
  add,
  clamp,
  cross,
  dist,
  dot,
  mul,
  normalize,
  projectOnSegment,
  roundPoint,
  samePoint,
  segmentIntersection,
  sub,
} from './geometry';
import type { Floor, Furniture, House, Id, Opening, OpeningKind, Point, RoomTag, Stair, Wall, WallKind } from './types';
import { defaultFloorName } from './levels';
import { furnDef } from './furniture';

let counter = 0;
export const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const wallLength = (w: Wall) => dist(w.a, w.b);
export const wallDir = (w: Wall) => normalize(sub(w.b, w.a));

export function makeWall(a: Point, b: Point, kind: WallKind): Wall {
  const p = WALL_PRESETS[kind];
  return {
    id: newId('w'),
    a: roundPoint(a),
    b: roundPoint(b),
    kind,
    thickness: p.thickness,
    height: p.height,
    bearing: p.bearing,
  };
}

export function addWalls(floor: Floor, segs: [Point, Point][], kind: WallKind): Floor {
  const walls = segs.filter(([a, b]) => dist(a, b) >= MIN_WALL).map(([a, b]) => makeWall(a, b, kind));
  if (!walls.length) return floor;
  return normalizeFloor({ ...floor, walls: [...floor.walls, ...walls] });
}

export function addRectangle(floor: Floor, p1: Point, p2: Point, kind: WallKind): Floor {
  const a = { x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y) };
  const c = { x: Math.max(p1.x, p2.x), y: Math.max(p1.y, p2.y) };
  const b = { x: c.x, y: a.y };
  const d = { x: a.x, y: c.y };
  return addWalls(
    floor,
    [
      [a, b],
      [b, c],
      [c, d],
      [d, a],
    ],
    kind,
  );
}

export function updateWall(floor: Floor, id: Id, patch: Partial<Omit<Wall, 'id'>>): Floor {
  return normalizeFloor({ ...floor, walls: floor.walls.map((w) => (w.id === id ? { ...w, ...patch } : w)) });
}

export function deleteWall(floor: Floor, id: Id): Floor {
  return normalizeFloor({
    ...floor,
    walls: floor.walls.filter((w) => w.id !== id),
    openings: floor.openings.filter((o) => o.wallId !== id),
  });
}

/** Flytta alla väggändar som ligger i någon av from-punkterna. Normaliserar inte. */
export function moveNodes(floor: Floor, moves: { from: Point; to: Point }[]): Floor {
  const target = (p: Point) => {
    const m = moves.find((mv) => samePoint(mv.from, p));
    return m ? roundPoint(m.to) : p;
  };
  return {
    ...floor,
    walls: floor.walls.map((w) => ({ ...w, a: target(w.a), b: target(w.b) })),
    breaks: floor.breaks?.map(target),
  };
}

// ---------- Brytpunkter ----------

export const isBreak = (floor: Floor, p: Point) => (floor.breaks ?? []).some((b) => samePoint(b, p));

/**
 * Bryt en vägg i punkten närmast p. Väggen blir två delar med en brytpunkt emellan:
 * dra i punkten för att få ett hörn, eller dra i en del för att bygga ut den.
 */
export function breakWall(floor: Floor, wallId: Id, p: Point): Floor | null {
  const w = floor.walls.find((x) => x.id === wallId);
  if (!w) return null;
  const L = wallLength(w);
  const dir = wallDir(w);
  const d = Math.round(dot(sub(p, w.a), dir) / 10) * 10;
  if (d < MIN_WALL || d > L - MIN_WALL) return null;
  // Inte mitt i en dörr eller ett fönster
  if (floor.openings.some((o) => o.wallId === w.id && Math.abs(o.offset - d) < o.width / 2 + 50)) return null;
  const at = roundPoint(add(w.a, mul(dir, d)));
  const f = splitWallAt(floor, w, at);
  return normalizeFloor({ ...f, breaks: [...(f.breaks ?? []), at] });
}

/** Bryt väggen så nära mitten som går (utan att hamna i en öppning) */
export function breakWallMiddle(floor: Floor, wallId: Id): Floor | null {
  const w = floor.walls.find((x) => x.id === wallId);
  if (!w) return null;
  const L = wallLength(w);
  for (let k = 0; k <= 20; k++)
    for (const sg of k === 0 ? [1] : [-1, 1]) {
      const r = breakWall(floor, wallId, add(w.a, mul(wallDir(w), L / 2 + sg * k * 100)));
      if (r) return r;
    }
  return null;
}

/** Ta bort en brytpunkt – väggarna slås ihop igen om de ligger i linje */
export function removeBreak(floor: Floor, p: Point): Floor {
  return normalizeFloor({ ...floor, breaks: (floor.breaks ?? []).filter((b) => !samePoint(b, p)) });
}

/**
 * Flytta väggar vinkelrätt (dra i en vägg). I en brytpunkt stannar grannväggen kvar och en ny
 * vägg byggs mellan den gamla och den nya punkten – så blir det en utbyggnad i stället för en sned vägg.
 */
export function pushWalls(floor: Floor, chainIds: Id[], nodes: Point[], off: Point, breakNodes: Point[]): Floor {
  const moves = nodes.map((n) => ({ from: n, to: add(n, off) }));
  if (!breakNodes.length || Math.hypot(off.x, off.y) < 1) return moveNodes(floor, moves);
  const atBreak = (p: Point) => breakNodes.some((b) => samePoint(b, p));
  const target = (p: Point) => (nodes.some((n) => samePoint(n, p)) ? roundPoint(add(p, off)) : p);
  const walls = floor.walls.map((w) => {
    if (chainIds.includes(w.id)) return { ...w, a: target(w.a), b: target(w.b) };
    // Väggar utanför kedjan följer bara med i vanliga hörn, inte i brytpunkter
    return { ...w, a: atBreak(w.a) ? w.a : target(w.a), b: atBreak(w.b) ? w.b : target(w.b) };
  });
  for (const b of breakNodes) {
    const src = floor.walls.find((w) => chainIds.includes(w.id) && (samePoint(w.a, b) || samePoint(w.b, b)));
    if (!src) continue;
    walls.push({ ...src, id: newId('w'), a: b, b: roundPoint(add(b, off)) });
  }
  return { ...floor, walls };
}

/** Ändra väggens längd genom att flytta slutpunkten (och allt som sitter i den) */
export function setWallLength(floor: Floor, id: Id, length: number): Floor {
  const w = floor.walls.find((x) => x.id === id);
  if (!w || length < MIN_WALL) return floor;
  const to = add(w.a, mul(wallDir(w), length));
  return normalizeFloor(moveNodes(floor, [{ from: w.b, to }]));
}

/** Alla väggar som ligger i linje med och hänger ihop med den givna väggen */
export function collinearChain(floor: Floor, wall: Wall): Wall[] {
  const dir = wallDir(wall);
  const onLine = (p: Point) => Math.abs(cross(sub(p, wall.a), dir)) < 2;
  const isCol = (w: Wall) => Math.abs(cross(wallDir(w), dir)) < 1e-3 && onLine(w.a) && onLine(w.b);
  const chain = [wall];
  const queue = [wall];
  while (queue.length) {
    const cur = queue.pop()!;
    for (const w of floor.walls) {
      if (chain.includes(w) || !isCol(w)) continue;
      // En brytpunkt delar kedjan – delarna kan flyttas var för sig
      if ([cur.a, cur.b].some((p) => !isBreak(floor, p) && (samePoint(p, w.a) || samePoint(p, w.b)))) {
        chain.push(w);
        queue.push(w);
      }
    }
  }
  return chain;
}

// ---------- Öppningar ----------

export function addOpening(
  floor: Floor,
  wallId: Id,
  kind: OpeningKind,
  offset: number,
  swing: 1 | -1,
  hingeAtStart: boolean,
): Floor {
  const p = OPENING_PRESETS[kind];
  const o: Opening = {
    id: newId(kind === 'fonster' ? 'f' : 'd'),
    wallId,
    kind,
    offset,
    width: p.width,
    height: p.height,
    sill: p.sill,
    swing,
    hingeAtStart,
    ...(kind === 'skjutdorr' ? { model: defaultSlideModel(floor.walls.find((w) => w.id === wallId)?.kind ?? 'innervagg') } : {}),
  };
  return clampOpenings({ ...floor, openings: [...floor.openings, o] });
}

/** Klistra in en kopia av en dörr/ett fönster (samma mått och modell) på en vägg */
export function addOpeningCopy(
  floor: Floor,
  wallId: Id,
  src: Opening,
  offset: number,
  swing: 1 | -1,
  hingeAtStart: boolean,
): Floor {
  const o: Opening = { ...src, id: newId(src.kind === 'fonster' ? 'f' : 'd'), wallId, offset, swing, hingeAtStart };
  return clampOpenings({ ...floor, openings: [...floor.openings, o] });
}

export function updateOpening(floor: Floor, id: Id, patch: Partial<Omit<Opening, 'id'>>): Floor {
  return clampOpenings({ ...floor, openings: floor.openings.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
}

export function deleteOpening(floor: Floor, id: Id): Floor {
  return { ...floor, openings: floor.openings.filter((o) => o.id !== id) };
}

export function openingsOverlap(floor: Floor, wallId: Id, offset: number, width: number, ignoreId?: Id) {
  return floor.openings.some(
    (o) => o.wallId === wallId && o.id !== ignoreId && Math.abs(o.offset - offset) < (o.width + width) / 2,
  );
}

function clampOpenings(floor: Floor): Floor {
  const openings: Opening[] = [];
  for (const o of floor.openings) {
    const w = floor.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const L = wallLength(w);
    const width = clamp(o.width, 300, Math.max(300, L - 20));
    if (width > L) continue;
    openings.push({ ...o, width, offset: clamp(o.offset, width / 2, L - width / 2) });
  }
  // Balkonger vars vägg är borta försvinner med den
  const balconies = floor.balconies?.filter((b) => floor.walls.some((w) => w.id === b.wallId));
  return { ...floor, openings, ...(floor.balconies ? { balconies: balconies?.length ? balconies : undefined } : {}) };
}

// ---------- Rum ----------

export function upsertRoomTag(floor: Floor, tag: RoomTag): Floor {
  const exists = floor.roomTags.some((t) => t.id === tag.id);
  return {
    ...floor,
    roomTags: exists ? floor.roomTags.map((t) => (t.id === tag.id ? tag : t)) : [...floor.roomTags, tag],
  };
}

export function deleteRoomTag(floor: Floor, id: Id): Floor {
  return { ...floor, roomTags: floor.roomTags.filter((t) => t.id !== id) };
}

// ---------- Normalisering ----------

function splitWallAt(floor: Floor, wall: Wall, p: Point): Floor {
  const d = dist(wall.a, p);
  const w1: Wall = { ...wall, id: newId('w'), b: p };
  const w2: Wall = { ...wall, id: newId('w'), a: p };
  return {
    ...floor,
    walls: floor.walls.flatMap((w) => (w.id === wall.id ? [w1, w2] : [w])),
    openings: floor.openings.map((o) =>
      o.wallId !== wall.id
        ? o
        : o.offset <= d
          ? { ...o, wallId: w1.id }
          : { ...o, wallId: w2.id, offset: o.offset - d },
    ),
    ...(floor.balconies
      ? { balconies: floor.balconies.map((b) => (b.wallId !== wall.id ? b : b.offset <= d ? { ...b, wallId: w1.id } : { ...b, wallId: w2.id, offset: b.offset - d })) }
      : {}),
  };
}

const sameProps = (a: Wall, b: Wall) =>
  a.kind === b.kind && a.thickness === b.thickness && a.height === b.height && a.bearing === b.bearing;

/** Slå ihop två väggar i linje som möts i en punkt där inget annat ansluter */
function mergeCollinear(floor: Floor): Floor {
  let f = floor;
  let changed = true;
  while (changed) {
    changed = false;
    const degree = new Map<string, Wall[]>();
    const key = (p: Point) => `${p.x},${p.y}`;
    for (const w of f.walls) {
      for (const p of [w.a, w.b]) {
        const k = key(p);
        degree.set(k, [...(degree.get(k) ?? []), w]);
      }
    }
    const breakKeys = new Set((f.breaks ?? []).map(key));
    for (const [k, ws] of degree) {
      if (ws.length !== 2 || breakKeys.has(k)) continue;
      const [w1, w2] = ws;
      if (!sameProps(w1, w2) || Math.abs(cross(wallDir(w1), wallDir(w2))) > 1e-3) continue;
      const n = key(w1.a) === k ? w1.a : w1.b;
      const P = samePoint(w1.a, n) ? w1.b : w1.a;
      const Q = samePoint(w2.a, n) ? w2.b : w2.a;
      if (samePoint(P, Q)) continue;
      // Måste ligga åt motsatta håll från n (annars vore det en dubblett)
      if (dot(sub(P, n), sub(Q, n)) >= 0) continue;
      const L1 = wallLength(w1);
      const L2 = wallLength(w2);
      const r1 = !samePoint(w1.a, P); // w1 vänd jämfört med nya väggen
      const r2 = !samePoint(w2.a, n);
      const merged: Wall = { ...w1, id: newId('w'), a: P, b: Q };
      const flip = (o: Opening): Opening => ({ ...o, swing: (o.swing * -1) as 1 | -1, hingeAtStart: !o.hingeAtStart });
      f = {
        ...f,
        walls: [...f.walls.filter((w) => w !== w1 && w !== w2), merged],
        openings: f.openings.map((o) => {
          if (o.wallId === w1.id) {
            const m = { ...o, wallId: merged.id, offset: r1 ? L1 - o.offset : o.offset };
            return r1 ? flip(m) : m;
          }
          if (o.wallId === w2.id) {
            const m = { ...o, wallId: merged.id, offset: L1 + (r2 ? L2 - o.offset : o.offset) };
            return r2 ? flip(m) : m;
          }
          return o;
        }),
        ...(f.balconies
          ? {
              balconies: f.balconies.map((b) =>
                b.wallId === w1.id
                  ? { ...b, wallId: merged.id, offset: r1 ? L1 - b.offset : b.offset }
                  : b.wallId === w2.id
                    ? { ...b, wallId: merged.id, offset: L1 + (r2 ? L2 - b.offset : b.offset) }
                    : b,
              ),
            }
          : {}),
      };
      changed = true;
      break;
    }
  }
  return f;
}

/**
 * Städar upp väggnätet efter varje ändring:
 * avrundar, tar bort för korta väggar, delar väggar där andra väggar ansluter eller korsar,
 * slår ihop väggar i linje och tar bort dubbletter.
 */
export function normalizeFloor(floor: Floor): Floor {
  const nodes: Point[] = [];
  const canon = (p: Point) => {
    const r = roundPoint(p);
    for (const n of nodes) if (dist(n, r) <= 2) return n;
    nodes.push(r);
    return r;
  };
  let f: Floor = {
    ...floor,
    walls: floor.walls
      .map((w) => ({ ...w, a: canon(w.a), b: canon(w.b) }))
      .filter((w) => wallLength(w) >= MIN_WALL),
  };
  if (floor.breaks) f.breaks = floor.breaks.map(canon);

  let changed = true;
  let guard = 0;
  while (changed && guard++ < 1000) {
    changed = false;
    outer: for (let i = 0; i < f.walls.length; i++) {
      for (let j = 0; j < f.walls.length; j++) {
        if (i === j) continue;
        const wi = f.walls[i];
        const wj = f.walls[j];
        // Ände av wj på mitten av wi → T-anslutning
        for (const p of [wj.a, wj.b]) {
          const pr = projectOnSegment(p, wi.a, wi.b);
          if (pr.dist <= 2 && pr.t > 0 && pr.t < 1 && dist(p, wi.a) > 2 && dist(p, wi.b) > 2) {
            f = splitWallAt(f, wi, p);
            changed = true;
            break outer;
          }
        }
        // Korsning mitt på båda
        if (i < j) {
          const x = segmentIntersection(wi.a, wi.b, wj.a, wj.b);
          if (x && x.t > 0 && x.t < 1 && x.u > 0 && x.u < 1) {
            const p = canon(x.point);
            if ([wi.a, wi.b, wj.a, wj.b].every((q) => dist(q, p) > 2)) {
              f = splitWallAt(f, wi, p);
              const wj2 = f.walls.find((w) => w.id === wj.id)!;
              f = splitWallAt(f, wj2, p);
              changed = true;
              break outer;
            }
          }
        }
      }
    }
  }

  f = mergeCollinear(f);

  const seen = new Set<string>();
  f = {
    ...f,
    walls: f.walls.filter((w) => {
      const k1 = `${w.a.x},${w.a.y}`;
      const k2 = `${w.b.x},${w.b.y}`;
      const k = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }),
  };
  return clampOpenings(keepBreaks(f));
}

/** Brytpunkter behövs bara där två väggar i linje möts – annars är det redan ett hörn */
function keepBreaks(f: Floor): Floor {
  if (!f.breaks?.length) return f;
  const breaks = f.breaks.filter((b, i, all) => {
    if (all.findIndex((x) => samePoint(x, b)) !== i) return false;
    const ws = f.walls.filter((w) => samePoint(w.a, b) || samePoint(w.b, b));
    return ws.length === 2 && Math.abs(cross(wallDir(ws[0]), wallDir(ws[1]))) < 1e-3;
  });
  return { ...f, breaks: breaks.length ? breaks : undefined };
}

// ---------- Trappor ----------

export function addStair(floor: Floor, center: Point, rotation = 0): Floor {
  const s: Stair = { id: newId('t'), center: roundPoint(center), rotation, ...STAIR_PRESET };
  return { ...floor, stairs: [...(floor.stairs ?? []), s] };
}

export function updateStair(floor: Floor, id: Id, patch: Partial<Omit<Stair, 'id'>>): Floor {
  return { ...floor, stairs: (floor.stairs ?? []).map((s) => (s.id === id ? { ...s, ...patch } : s)) };
}

export function deleteStair(floor: Floor, id: Id): Floor {
  return { ...floor, stairs: (floor.stairs ?? []).filter((s) => s.id !== id) };
}

// ---------- Våningar ----------

/**
 * Lägg till en våning ovanför den översta eller under den understa.
 * Ytterväggarna kopieras från närmaste våning så att man har något att utgå från.
 */
export function addFloor(house: House, where: 'above' | 'below'): { house: House; floorId: Id } {
  const levels = house.floors.map((f) => f.level);
  const level = where === 'above' ? Math.max(...levels) + 1 : Math.min(...levels) - 1;
  const source = house.floors.find((f) => f.level === (where === 'above' ? level - 1 : level + 1))!;
  const walls = source.walls.filter((w) => w.kind === 'yttervagg').map((w) => ({ ...w, id: newId('w') }));
  const floor: Floor = normalizeFloor({
    id: newId('plan'),
    name: defaultFloorName(level),
    level,
    walls,
    openings: [],
    roomTags: [],
    stairs: [],
  });
  return { house: { ...house, floors: [...house.floors, floor] }, floorId: floor.id };
}

export function deleteFloor(house: House, id: Id): House {
  if (house.floors.length <= 1) return house;
  const f = house.floors.find((x) => x.id === id);
  if (!f) return house;
  // Flytta ner/upp våningarna ovanför/under så att nivåerna hänger ihop
  const floors = house.floors
    .filter((x) => x.id !== id)
    .map((x) => {
      if (f.level >= 0 && x.level > f.level) return { ...x, level: x.level - 1 };
      if (f.level < 0 && x.level < f.level) return { ...x, level: x.level + 1 };
      return x;
    });
  // Om entréplanet togs bort blir våningen ovanför nytt entréplan
  if (!floors.some((x) => x.level === 0)) {
    const min = Math.min(...floors.filter((x) => x.level > 0).map((x) => x.level));
    if (Number.isFinite(min)) return { ...house, floors: floors.map((x) => (x.level > 0 ? { ...x, level: x.level - min } : x)) };
  }
  return { ...house, floors };
}

// ---------- Möbler ----------

export function addFurniture(floor: Floor, type: string, center: Point, rotation: number): { floor: Floor; id: Id } | null {
  const def = furnDef(type);
  if (!def) return null;
  const f: Furniture = { id: newId('m'), type, center: roundPoint(center), rotation, w: def.w, d: def.d, h: def.h, color: def.color, ...(def.lift ? { z: def.lift } : {}) };
  return { floor: { ...floor, furniture: [...(floor.furniture ?? []), f] }, id: f.id };
}

export function updateFurniture(floor: Floor, id: Id, patch: Partial<Omit<Furniture, 'id'>>): Floor {
  return { ...floor, furniture: (floor.furniture ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f)) };
}

export function deleteFurniture(floor: Floor, id: Id): Floor {
  return { ...floor, furniture: (floor.furniture ?? []).filter((f) => f.id !== id) };
}

// ---------- Räta upp väggar ----------

const MAX_SKEW = Math.tan((3 * Math.PI) / 180);

/** Väggar som är nästan men inte helt vågräta/lodräta i planen (högst 3° snett) */
export function crookedWalls(floor: Floor): Wall[] {
  return floor.walls.filter((w) => {
    const dx = Math.abs(w.b.x - w.a.x);
    const dy = Math.abs(w.b.y - w.a.y);
    return (dy > 0.5 && dy <= dx * MAX_SKEW) || (dx > 0.5 && dx <= dy * MAX_SKEW);
  });
}

/**
 * Räta upp nästan raka väggar: hörn som ska ligga på samma linje får exakt samma koordinat.
 * Väggar som är snedställda med flit (mer än 3°) lämnas orörda.
 */
export function straightenWalls(floor: Floor): Floor {
  const key = (p: Point) => `${p.x},${p.y}`;
  const parentX = new Map<string, string>();
  const parentY = new Map<string, string>();
  const find = (m: Map<string, string>, k: string): string => {
    const p = m.get(k) ?? k;
    if (p === k) return k;
    const r = find(m, p);
    m.set(k, r);
    return r;
  };
  const union = (m: Map<string, string>, a: string, b: string) => m.set(find(m, a), find(m, b));
  for (const w of floor.walls) {
    const dx = Math.abs(w.b.x - w.a.x);
    const dy = Math.abs(w.b.y - w.a.y);
    if (dy <= dx * MAX_SKEW) union(parentY, key(w.a), key(w.b)); // vågrät → samma y
    if (dx <= dy * MAX_SKEW) union(parentX, key(w.a), key(w.b)); // lodrät → samma x
  }
  const nodes = new Map<string, Point>();
  for (const w of floor.walls) for (const p of [w.a, w.b]) nodes.set(key(p), p);
  const avg = (m: Map<string, string>, axis: 'x' | 'y') => {
    const sums = new Map<string, { s: number; n: number }>();
    for (const [k, p] of nodes) {
      const r = find(m, k);
      const e = sums.get(r) ?? { s: 0, n: 0 };
      e.s += p[axis];
      e.n++;
      sums.set(r, e);
    }
    return (k: string) => {
      const e = sums.get(find(m, k))!;
      return e.n > 1 ? Math.round(e.s / e.n / 10) * 10 : nodes.get(k)![axis];
    };
  };
  const ax = avg(parentX, 'x');
  const ay = avg(parentY, 'y');
  const moves = [...nodes.entries()]
    .map(([k, p]) => ({ from: p, to: { x: ax(k), y: ay(k) } }))
    .filter((m) => m.from.x !== m.to.x || m.from.y !== m.to.y);
  return moves.length ? normalizeFloor(moveNodes(floor, moves)) : floor;
}
