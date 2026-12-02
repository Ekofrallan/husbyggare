import { add, leftNormal, mul } from './geometry';
import { floorElevations, sortedFloors } from './levels';
import { wallDir } from './ops';
import { detectRooms } from './rooms';
import type { Floor, House, Opening, Point, WalkStart } from './types';
import { isOuterKind } from './types';
import { outwardNormal } from './wallgeom';
import { shiftedWall } from './wallshift';

/** Dörrar och öppningar man kan gå igenom */
export const isPassable = (o: Opening) => o.kind !== 'fonster' && o.sill < 400;

/**
 * Startpunkt för gå-läget vid en dörr: en bit utanför dörren, vänd in mot den.
 * För en ytterdörr står man ute; för en innerdörr på den sida dörren slår upp mot.
 */
export function doorStart(floor: Floor, o: Opening): WalkStart | null {
  const w0 = floor.walls.find((x) => x.id === o.wallId);
  if (!w0) return null;
  const w = shiftedWall(floor, w0);
  const d = wallDir(w);
  const mid = add(w.a, mul(d, o.offset));
  const out = (isOuterKind(w0.kind) && outwardNormal(w0, detectRooms(floor))) || mul(leftNormal(d), o.swing);
  const p = add(mid, mul(out, w.thickness / 2 + 1200));
  return { floorId: floor.id, p, yaw: Math.atan2(-out.y, -out.x), doorId: o.id };
}

/** Den dörr gå-läget startar vid om man inte valt någon själv: en ytterdörr på bottenvåningen */
export function defaultStart(house: House): WalkStart | null {
  const elev = floorElevations(house);
  const floors = sortedFloors(house).sort((a, b) => Math.abs(elev.get(a.id) ?? 0) - Math.abs(elev.get(b.id) ?? 0));
  for (const f of floors) {
    const doors = f.openings.filter((o) => (o.kind === 'dorr' || o.kind === 'skjutdorr') && isOuterKind(f.walls.find((w) => w.id === o.wallId)?.kind ?? 'innervagg'));
    // Den bredaste ytterdörren (oftast entrén)
    const o = doors.sort((a, b) => b.width - a.width)[0];
    if (o) return doorStart(f, o);
  }
  return null;
}

/** Var startpunkten är satt, för att visa den i ritningen */
export function startOn(house: House, floor: Floor): { p: Point; yaw: number } | null {
  const s = house.walkStart;
  return s && s.floorId === floor.id ? s : null;
}
