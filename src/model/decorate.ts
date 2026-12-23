// Inred rummen: lägger ut småsaker där de brukar finnas – kuddar i soffan, tavlor ovanför soffan och sängen,
// skål och vas på borden, böcker på byrån och skrivbordet, en matta under soffbordet, växter i lediga hörn
// och gardiner vid fönstren i vardagsrum, sovrum och kontor.
// Sakerna märks som automatiska: nästa gång man trycker tas de bort och läggs om efter hur rummen ser ut då.
import { furnCorners, furnDef, furnTop, toPlan } from './furniture';
import { pointInPolygon, projectOnSegment } from './geometry';
import { floorBelow, floorHeight, floorToFloor, stairGeometry } from './levels';
import { newId, wallDir } from './ops';
import { ceilingHeights } from './roomheight';
import { detectRooms, type Room } from './rooms';
import type { Floor, Furniture, House, Point } from './types';

const SOFAS = new Set(['soffa2', 'soffa3']);
const isBed = (t: string) => t.startsWith('sang');
const LIVING = new Set(['vardagsrum', 'sovrum', 'kontor']);
const PLANT_ROOMS: Record<string, string> = { vardagsrum: 'golvvaxt', sovrum: 'krukvaxt', kontor: 'kalatea', hall: 'kalatea', kok: 'krukvaxt' };

const rotFacing = (n: Point) => ((Math.round((Math.atan2(n.y, n.x) * 180) / Math.PI - 90) % 360) + 360) % 360;

function overlaps(a: Point[], b: Point[]) {
  return a.some((p) => pointInPolygon(p, b)) || b.some((p) => pointInPolygon(p, a));
}

/** Trappor på våningen och trapphål från våningen under – där får inget ställas */
function stairAreas(house: House, floor: Floor): Point[][] {
  const below = floorBelow(house, floor);
  return [floor, ...(below ? [below] : [])].flatMap((f) => (f.stairs ?? []).map((s) => stairGeometry(s, floorToFloor(f)).outline));
}

export function decorateFloor(floor: Floor, house?: House): { floor: Floor; added: number } {
  const stairs = house ? stairAreas(house, floor) : [];
  const heights = house ? ceilingHeights(house) : null;
  const kept = (floor.furniture ?? []).filter((f) => !f.auto);
  const rooms = detectRooms(floor).filter((r) => r.type !== 'ute' && r.type !== 'luftrum');
  const added: Furniture[] = [];
  const solid = () => [...kept, ...added].filter((f) => !(f.z ?? 0) && !furnDef(f.type)?.decor && f.type !== 'matta');
  const roomOf = (p: Point): Room | undefined => rooms.find((r) => pointInPolygon(p, r.inner));
  const doors = floor.openings
    .filter((o) => o.kind === 'dorr' || o.kind === 'skjutdorr' || o.kind === 'oppning')
    .map((o) => {
      const w = floor.walls.find((x) => x.id === o.wallId);
      if (!w) return null;
      const d = wallDir(w);
      return { id: o.id, p: { x: w.a.x + d.x * o.offset, y: w.a.y + d.y * o.offset }, r: o.width / 2 + 700 };
    })
    .filter((x): x is { id: string; p: Point; r: number } => !!x);
  const nearDoor = (p: Point, except?: string) => doors.some((d) => d.id !== except && Math.hypot(d.p.x - p.x, d.p.y - p.y) < d.r);

  const put = (type: string, center: Point, rotation: number, o: Partial<Furniture> = {}) => {
    const def = furnDef(type);
    if (!def) return null;
    const f: Furniture = {
      id: newId('m'),
      type,
      center: { x: Math.round(center.x), y: Math.round(center.y) },
      rotation: ((Math.round(rotation) % 360) + 360) % 360,
      w: def.w,
      d: def.d,
      h: def.h,
      color: def.color,
      auto: true,
      ...o,
    };
    if (f.z !== undefined) f.z = Math.round(f.z);
    added.push(f);
    return f;
  };
  /** Får en sak stå på golvet här: i rummet, inte i en dörr och inte i en annan möbel */
  const floorFree = (f: Pick<Furniture, 'center' | 'rotation' | 'w' | 'd'>, room: Room) => {
    const c = furnCorners(f);
    if (!c.every((p) => pointInPolygon(p, room.inner)) || nearDoor(f.center)) return false;
    if (stairs.some((s) => overlaps(c, s) || pointInPolygon(f.center, s))) return false;
    return !solid().some((o) => overlaps(c, furnCorners(o)));
  };
  /** Finns en vägg precis bakom punkten (för tavlor) */
  const wallBehind = (p: Point) => floor.walls.some((w) => w.kind !== 'racke' && w.kind !== 'oppen' && projectOnSegment(p, w.a, w.b).dist < w.thickness / 2 + 200);

  let alt = 0;
  for (const o of kept) {
    const room = roomOf(o.center);
    if (!room) continue;
    const top = furnTop(o);
    if (SOFAS.has(o.type)) {
      const w = Math.min(900, o.w - 500);
      if (w > 300) put('kuddar', toPlan(o, { x: 0, y: -o.d * 0.18 }), o.rotation, { w, z: o.h * 0.55 });
      const back = toPlan(o, { x: 0, y: -o.d / 2 + 20 });
      if (wallBehind(back)) {
        const tw = Math.min(1000, Math.round(o.w * 0.5));
        put('tavla2', back, o.rotation, { w: tw, h: Math.round(tw * 0.66), z: Math.max(o.h + 350, 1150) });
      }
      const basket = { center: toPlan(o, { x: o.w / 2 + 260, y: o.d * 0.15 }), rotation: o.rotation, w: 383, d: 295 };
      if (floorFree(basket, room)) put('korg', basket.center, basket.rotation);
    } else if (isBed(o.type)) {
      const back = toPlan(o, { x: 0, y: -o.d / 2 + 20 });
      if (wallBehind(back)) {
        const tw = Math.min(1200, Math.round(o.w * 0.55));
        put('tavla2', back, o.rotation, { w: tw, h: Math.round(tw * 0.62), z: 1200 });
      }
    } else if (o.type === 'nattduksbord') {
      put(alt++ % 2 ? 'vas2' : 'litenvaxt', toPlan(o, { x: 0, y: 0 }), o.rotation, { z: top });
    } else if (o.type === 'soffbord' || o.type === 'soffbordrunt') {
      put('skal', o.center, o.rotation, { z: top });
      const hasRug = kept.some((m) => m.type === 'matta' && roomOf(m.center) === room);
      if (!hasRug) {
        const rw = o.type === 'soffbordrunt' ? o.w + 900 : o.w + 1000;
        const rd = o.type === 'soffbordrunt' ? o.d + 900 : o.d + 1000;
        put('matta', o.center, o.rotation, { w: rw, d: rd, color: '#cbbfa8' });
      }
    } else if (o.type === 'matbord' || o.type === 'matbordrunt') {
      put('vas1', o.center, o.rotation, { z: top });
    } else if (o.type === 'byra' || o.type === 'tvbank') {
      put('bocker', toPlan(o, { x: -o.w * 0.22, y: -o.d * 0.1 }), o.rotation, { z: top, w: Math.min(550, Math.round(o.w * 0.4)) });
    } else if (o.type === 'skrivbord') {
      put('bocker', toPlan(o, { x: -o.w * 0.3, y: -o.d * 0.25 }), o.rotation, { z: top, w: Math.min(550, Math.round(o.w * 0.3)) });
      put('litenvaxt', toPlan(o, { x: o.w * 0.38, y: -o.d * 0.25 }), o.rotation, { z: top });
    }
  }

  // Kök och badrum
  /** Plats på väggen: i rummet, inte vid en dörr och ingen hög möbel i vägen (från höjden z och uppåt) */
  const wallFree = (f: Pick<Furniture, 'center' | 'rotation' | 'w' | 'd'>, room: Room, z: number) => {
    const c = furnCorners(f);
    if (!pointInPolygon(f.center, room.inner) || nearDoor(f.center)) return false;
    return !solid().some((o) => (o.z ?? 0) + furnTop(o) > z && overlaps(c, furnCorners(o)));
  };
  /** Hur högt kaklet bakom en bänk kan gå: upp till överskåpen, men bara till fönsterbänken där ett fönster sitter */
  const tileHeight = (p: Point, halfW: number) => {
    let h = 550;
    for (const o of floor.openings) {
      const w = floor.walls.find((x) => x.id === o.wallId);
      if (!w || projectOnSegment(p, w.a, w.b).dist > w.thickness / 2 + 60) continue;
      const d = wallDir(w);
      const along = (p.x - w.a.x) * d.x + (p.y - w.a.y) * d.y;
      if (Math.abs(along - o.offset) >= o.width / 2 + halfW) continue;
      h = Math.min(h, o.sill - 900 - 20);
    }
    return h;
  };
  const tile = (p: Point, rotation: number, w: number) => {
    const h = tileHeight(p, w / 2);
    if (h >= 80) put('stankskydd', p, rotation, { w, h, z: 900 });
  };
  const COUNTER_TYPES = ['kokbank', 'diskbank', 'spis', 'hallflakt', 'diskmaskin', 'hornskap', 'hornskaph'];
  const ON_COUNTER = ['skarbrada', 'vattenkokare', 'skal', 'litenvaxt'];
  let onCounter = 0;
  for (const o of kept) {
    const room = roomOf(o.center);
    if (!room) continue;
    if (COUNTER_TYPES.includes(o.type)) {
      // Kakel mellan bänken och överskåpen, där bänken står mot en vägg
      if (wallBehind(toPlan(o, { x: 0, y: -o.d / 2 - 20 }))) tile(toPlan(o, { x: 0, y: -o.d / 2 + 4 }), o.rotation, o.w);
      if (o.type === 'hornskap' || o.type === 'hornskaph') {
        const cs = o.type === 'hornskap' ? -1 : 1;
        if (wallBehind(toPlan(o, { x: cs * (o.w / 2 + 20), y: 0 }))) tile(toPlan(o, { x: cs * (o.w / 2 - 4), y: 0 }), o.rotation + cs * 90, o.d);
      }
      // Köksfläkt ovanför spisen, om det inte redan sitter en fläkt eller ett skåp där.
      // Står spisen på en köksö hänger fläkten i taket
      if (o.type === 'spis') {
        const busy = [...kept, ...added].some((m) => (m.type === 'koksflakt' || m.type === 'koksflakto' || m.type === 'overskap') && Math.hypot(m.center.x - o.center.x, m.center.y - o.center.y) < 400);
        if (!busy && wallBehind(toPlan(o, { x: 0, y: -o.d / 2 - 20 }))) put('koksflakt', toPlan(o, { x: 0, y: -o.d / 2 + 250 }), o.rotation);
        else if (!busy) put('koksflakto', o.center, o.rotation, { z: 1650, h: Math.round(Math.max(400, (heights ? heights(floor, o.center) : floorHeight(floor)) - 1650)) });
      }
      // Saker på bänkskivan: en sak per bänk, inte på spisen eller i diskhon
      if ((o.type === 'kokbank' || o.type === 'hornskap' || o.type === 'hornskaph') && onCounter < ON_COUNTER.length) {
        const t = ON_COUNTER[onCounter++];
        put(t, toPlan(o, { x: o.w * (onCounter % 2 ? -0.18 : 0.18), y: -o.d * 0.18 }), o.rotation + (t === 'skarbrada' ? 8 : 0), { z: 900 });
      }
    } else if (o.type === 'handfat') {
      put('tvalpump', toPlan(o, { x: o.w * 0.3, y: -o.d * 0.28 }), o.rotation, { z: 862 });
      for (const side of [1, -1]) {
        const c = { center: toPlan(o, { x: side * (o.w / 2 + 320), y: -o.d / 2 + 30 }), rotation: o.rotation, w: 500, d: 60 };
        if (wallBehind(toPlan(o, { x: side * (o.w / 2 + 320), y: -o.d / 2 - 20 })) && wallFree(c, room, 1000)) {
          put('handduk', c.center, o.rotation, { z: 1000, color: '#7fa8b8' });
          break;
        }
      }
    } else if (o.type === 'wc') {
      for (const side of [1, -1]) {
        const c = { center: toPlan(o, { x: side * (o.w / 2 + 180), y: -o.d / 2 + 60 }), rotation: o.rotation, w: 160, d: 120 };
        if (wallBehind(toPlan(o, { x: side * (o.w / 2 + 180), y: -o.d / 2 - 20 })) && wallFree(c, room, 700)) {
          put('pappershallare', c.center, o.rotation, { z: 700 });
          break;
        }
      }
    } else if (o.type === 'dusch' || o.type === 'badkar') {
      const m = { center: toPlan(o, { x: 0, y: o.d / 2 + 290 }), rotation: o.rotation, w: 800, d: 500 };
      if (floorFree(m, room)) put('badmatta', m.center, o.rotation);
      for (const side of [1, -1]) {
        const c = { center: toPlan(o, { x: side * (o.w / 2 + 300), y: -o.d / 2 + 30 }), rotation: o.rotation, w: 500, d: 60 };
        if (wallBehind(toPlan(o, { x: side * (o.w / 2 + 300), y: -o.d / 2 - 20 })) && wallFree(c, room, 1000)) {
          put('handduk', c.center, o.rotation, { z: 1000, color: '#d8b98f' });
          break;
        }
      }
    }
  }

  // Växter i ett ledigt hörn, och gardiner vid fönstren
  const fh = floorHeight(floor);
  for (const room of rooms) {
    const plant = PLANT_ROOMS[room.type];
    if (plant && room.area >= 8) {
      const P = room.inner;
      const def = furnDef(plant)!;
      for (let i = 0; i < P.length; i++) {
        const a = P[(i + P.length - 1) % P.length], c = P[i], b = P[(i + 1) % P.length];
        const u1 = { x: a.x - c.x, y: a.y - c.y }, u2 = { x: b.x - c.x, y: b.y - c.y };
        const l1 = Math.hypot(u1.x, u1.y), l2 = Math.hypot(u2.x, u2.y);
        if (l1 < 1200 || l2 < 1200) continue;
        const off = Math.max(def.w, def.d) / 2 + 80;
        const p = { x: c.x + (u1.x / l1 + u2.x / l2) * off, y: c.y + (u1.y / l1 + u2.y / l2) * off };
        const cand = { center: p, rotation: 0, w: def.w, d: def.d };
        if (!pointInPolygon(p, P) || !floorFree(cand, room)) continue;
        put(plant, p, 0);
        break;
      }
    }
    if (!LIVING.has(room.type)) continue;
    for (const o of floor.openings) {
      if (!(o.kind === 'fonster' || o.kind === 'skjutdorr' || o.model === 'glas') || !room.wallIds?.includes(o.wallId)) continue;
      const w = floor.walls.find((x) => x.id === o.wallId);
      if (!w) continue;
      const d = wallDir(w);
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      let n = { x: -d.y, y: d.x };
      const mid = { x: w.a.x + d.x * o.offset, y: w.a.y + d.y * o.offset };
      if (!pointInPolygon({ x: mid.x + n.x * (w.thickness / 2 + 150), y: mid.y + n.y * (w.thickness / 2 + 150) }, room.inner)) n = { x: -n.x, y: -n.y };
      const cw = 360;
      for (const side of [-1, 1]) {
        const s = o.offset + side * (o.width / 2 + cw / 2 - 40);
        if (s < cw / 2 || s > L - cw / 2) continue;
        const p = { x: w.a.x + d.x * s + n.x * (w.thickness / 2 + 70), y: w.a.y + d.y * s + n.y * (w.thickness / 2 + 70) };
        // Inte två gardiner på samma ställe (mellan två fönster tätt intill varandra) och inte framför en dörr
        if (added.some((f) => f.type === 'gardin' && Math.hypot(f.center.x - p.x, f.center.y - p.y) < cw)) continue;
        const cand = { center: p, rotation: rotFacing(n), w: cw, d: 100 };
        if (!pointInPolygon(p, room.inner) || nearDoor(p, o.id) || solid().some((f) => overlaps(furnCorners(cand), furnCorners(f)))) continue;
        put('gardin', p, rotFacing(n), { w: cw, h: Math.min(2450, fh - 40) });
      }
    }
  }

  return { floor: { ...floor, furniture: [...kept, ...added] }, added: added.length };
}
