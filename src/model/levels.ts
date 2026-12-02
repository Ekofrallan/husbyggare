// Våningar: höjder, ordning och trappgeometri.
import { DEFAULT_WALL_HEIGHT, JOIST, STAIR_RULES } from './defaults';
import { add, mul } from './geometry';
import type { Floor, House, Point, Stair } from './types';

/** Vägghöjd för en våning (högsta väggen) */
export const floorHeight = (f: Floor) => (f.walls.length ? Math.max(...f.walls.map((w) => w.height)) : DEFAULT_WALL_HEIGHT);

/** Golv-till-golv-höjd från denna våning till nästa */
export const floorToFloor = (f: Floor) => floorHeight(f) + JOIST;

export const sortedFloors = (h: House) => h.floors.slice().sort((a, b) => a.level - b.level);

export const floorAbove = (h: House, f: Floor) => h.floors.find((x) => x.level === f.level + 1) ?? null;
export const floorBelow = (h: House, f: Floor) => h.floors.find((x) => x.level === f.level - 1) ?? null;

/** Färdigt golv för varje våning relativt entréplanet (mm) */
export function floorElevations(h: House): Map<string, number> {
  const out = new Map<string, number>();
  const fl = sortedFloors(h);
  const zero = fl.findIndex((f) => f.level === 0);
  if (zero < 0) {
    fl.forEach((f) => out.set(f.id, 0));
    return out;
  }
  out.set(fl[zero].id, 0);
  let z = 0;
  for (let i = zero + 1; i < fl.length; i++) {
    z += floorToFloor(fl[i - 1]);
    out.set(fl[i].id, z);
  }
  z = 0;
  for (let i = zero - 1; i >= 0; i--) {
    z -= floorToFloor(fl[i]);
    out.set(fl[i].id, z);
  }
  return out;
}

export function defaultFloorName(level: number) {
  if (level === 0) return 'Plan 1';
  if (level > 0) return `Plan ${level + 1}`;
  return level === -1 ? 'Källare' : `Källare ${-level}`;
}

export interface StairGeom {
  dir: Point;
  perp: Point;
  corners: Point[];
  /** Antal steghöjder */
  rises: number;
  /** Antal plansteg (rises − 1, översta steget är golvet ovanför) */
  treads: number;
  rise: number;
  going: number;
  /** 2 × steghöjd + stegdjup */
  stepRule: number;
  /** Mittpunkt på varje plansteg-linje, från nedersta */
  lines: [Point, Point][];
  bottom: Point;
  top: Point;
}

export function stairGeometry(s: Stair, f2f: number): StairGeom {
  const r = (s.rotation * Math.PI) / 180;
  const dir = { x: Math.round(Math.cos(r) * 1e9) / 1e9, y: Math.round(Math.sin(r) * 1e9) / 1e9 };
  const perp = { x: -dir.y, y: dir.x };
  const at = (along: number, across: number) => add(s.center, add(mul(dir, along), mul(perp, across)));
  const L = s.length;
  const W = s.width;
  const rises = Math.max(2, Math.ceil(f2f / STAIR_RULES.targetRise));
  const treads = rises - 1;
  const going = L / treads;
  const lines: [Point, Point][] = [];
  for (let i = 1; i < treads; i++) lines.push([at(-L / 2 + i * going, -W / 2), at(-L / 2 + i * going, W / 2)]);
  const rise = f2f / rises;
  return {
    dir,
    perp,
    corners: [at(-L / 2, -W / 2), at(L / 2, -W / 2), at(L / 2, W / 2), at(-L / 2, W / 2)],
    rises,
    treads,
    rise,
    going,
    stepRule: 2 * rise + going,
    lines,
    bottom: at(-L / 2, 0),
    top: at(L / 2, 0),
  };
}
