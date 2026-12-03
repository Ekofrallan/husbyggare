// Rumsetiketter som följer med när väggar flyttas.
//
// Ett rums namn och typ sitter på en punkt (RoomTag.at). När väggarna dras ska punkten följa med rummet:
// den behåller sitt läge i förhållande till rummet (andel av bredd och höjd), och hamnar den ändå
// utanför rummet läggs den i rummets mitt. Då tappar rummet aldrig sitt namn eller sin typ.
import { labelPoint, pointInPolygon } from './geometry';
import { detectRooms, roomAt, type Room } from './rooms';
import type { Floor, Point } from './types';

const roomCache = new WeakMap<Floor, Room[]>();
const roomsOf = (f: Floor) => {
  let r = roomCache.get(f);
  if (!r) roomCache.set(f, (r = detectRooms(f)));
  return r;
};

function bbox(poly: Point[]) {
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

/** Hur lika två rum är, mätt på vilka väggar de har gemensamt (0–1) */
function likeness(a: Room, b: Room) {
  const A = new Set(a.wallIds ?? []);
  const B = b.wallIds ?? [];
  if (!A.size || !B.length) return 0;
  const common = B.filter((id) => A.has(id)).length;
  return common / (A.size + B.length - common);
}

/**
 * Flyttar rumsetiketterna i after så att de följer med sina rum från before.
 * Rör bara etiketter som ändringen själv inte flyttat. Returnerar samma objekt om inget behöver ändras.
 */
export function followRoomTags(before: Floor, after: Floor): Floor {
  if (before.walls === after.walls || !after.roomTags.length) return after;
  const oldRooms = roomsOf(before);
  const newRooms = roomsOf(after);
  // Har nya väggar ritats (rummet delas) får etiketten ligga kvar så länge den är kvar i sitt rum
  const oldIds = new Set(before.walls.map((w) => w.id));
  const added = after.walls.some((w) => !oldIds.has(w.id));
  let changed = false;
  const tags = after.roomTags.map((t) => {
    const old = before.roomTags.find((x) => x.id === t.id);
    if (!old || old.at.x !== t.at.x || old.at.y !== t.at.y) return t;
    const from = roomAt(oldRooms, t.at);
    if (!from) return t;
    // Samma rum efter ändringen: det med flest gemensamma väggar
    let best: Room | null = null;
    let score = 0;
    for (const r of newRooms) {
      const s = likeness(from, r);
      if (s > score) {
        score = s;
        best = r;
      }
    }
    if (!best) return t;
    const stays = pointInPolygon(t.at, best.inner) && roomAt(newRooms, t.at) === best;
    if (added && stays) return t;
    // Behåll läget i förhållande till rummet
    const a = bbox(from.inner);
    const b = bbox(best.inner);
    const fx = a.x1 - a.x0 > 1 ? (t.at.x - a.x0) / (a.x1 - a.x0) : 0.5;
    const fy = a.y1 - a.y0 > 1 ? (t.at.y - a.y0) / (a.y1 - a.y0) : 0.5;
    let at = { x: b.x0 + fx * (b.x1 - b.x0), y: b.y0 + fy * (b.y1 - b.y0) };
    // Hamnar den utanför rummet (eller i ett annat rum): lägg den i rummets mitt
    if (!pointInPolygon(at, best.inner) || roomAt(newRooms, at) !== best) at = stays ? t.at : labelPoint(best.inner);
    if (Math.abs(at.x - t.at.x) < 0.5 && Math.abs(at.y - t.at.y) < 0.5) return t;
    changed = true;
    return { ...t, at: { x: Math.round(at.x * 10) / 10, y: Math.round(at.y * 10) / 10 } };
  });
  return changed ? { ...after, roomTags: tags } : after;
}
