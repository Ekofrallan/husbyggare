// Skorstenar: varje kamin, kakelugn eller öppen spis får automatiskt en skorsten (sparas inte) som går
// rakt upp från eldstaden, genom bjälklagen på våningarna ovanför och ut genom taket.
import { furnAxes, furnDef, toPlan } from './furniture';
import { add, mul, pointInPolygon, projectOnSegment } from './geometry';
import { floorAbove, floorElevations, floorHeight, floorToFloor, sortedFloors } from './levels';
import { roofModel, roofZAt } from './roof';
import { buildingFootprint, detectRooms } from './rooms';
import type { Floor, Furniture, House, Point } from './types';

export type ChimneyKind = 'stal' | 'murad';

export const CHIMNEY_LABEL: Record<ChimneyKind, string> = {
  stal: 'Isolerad stålskorsten',
  murad: 'Murad skorsten',
};

/** Avstånd (mm) från skorstenens utsida till brännbart material (bjälkar, takstolar) */
export const FIRE_GAP = 100;
/** Mynningen ligger så här högt över taket där skorstenen går ut (förenklad regel) */
export const ABOVE_ROOF = 1000;

export interface Chimney {
  f: Furniture;
  floor: Floor;
  kind: ChimneyKind;
  /** Ytterdiameter (stål) eller sida (murad), mm */
  size: number;
  center: Point;
  /** Lokala axlar (den murade skorstenen vrids som eldstaden) */
  ax: Point;
  /** Var skorstenen börjar och mynningen, räknat från husets nollnivå (mm) */
  z0: number;
  top: number;
  /** Takytans höjd där skorstenen går ut (mm), null om inget tak finns ovanför */
  roofZ: number | null;
  /** Våningarna ovanför eldstaden som skorstenen går igenom */
  through: Floor[];
  /** Våningen där skorstenen går ut genom taket */
  last: Floor;
  /** Total längd (mm) från eldstaden till mynningen */
  length: number;
  warnings: string[];
  info: string[];
}

const cache = new WeakMap<House, Chimney[]>();

/** Bestämd form i texterna */
const THE: Record<string, string> = { braskamin: 'braskaminen', kakelugn: 'kakelugnen', oppenspis: 'den öppna spisen' };

/** Skorstenens kontur i planen, utökad med margin mm runt om */
export function chimneyOutline(c: Pick<Chimney, 'kind' | 'size' | 'center' | 'ax'>, margin = 0): Point[] {
  const r = c.size / 2 + margin;
  if (c.kind === 'stal' && margin < FIRE_GAP / 2) {
    const n = 20;
    return Array.from({ length: n }, (_, i) => {
      const t = (2 * Math.PI * i) / n;
      return { x: c.center.x + r * Math.cos(t), y: c.center.y + r * Math.sin(t) };
    });
  }
  // Murad skorsten, och hålet i bjälklag/tak (alltid fyrkantigt)
  const ay = { x: -c.ax.y, y: c.ax.x };
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([sx, sy]) => add(c.center, add(mul(c.ax, sx * r), mul(ay, sy * r))));
}

/** Alla skorstenar i huset */
export function chimneys(house: House): Chimney[] {
  const hit = cache.get(house);
  if (hit) return hit;
  const out: Chimney[] = [];
  const elev = floorElevations(house);
  const rm = roofModel(house);
  for (const floor of sortedFloors(house)) {
    for (const f of floor.furniture ?? []) {
      const def = furnDef(f.type);
      if (!def?.chimney) continue;
      const ch = def.chimney;
      const sx = f.w / def.w;
      const sy = f.d / def.d;
      const sz = f.h / def.h;
      const center = toPlan(f, { x: ch.x * sx, y: ch.y * sy });
      const { ax } = furnAxes(f.rotation);
      const base = elev.get(floor.id) ?? 0;
      const z0 = base + ch.z * sz;
      const warnings: string[] = [];
      const info: string[] = [];
      const name = THE[f.type] ?? 'eldstaden';
      const fp0 = buildingFootprint(floor).outer;
      if (!fp0.some((p) => pointInPolygon(center, p))) {
        warnings.push(`Eldstaden (${name}) står utanför huset på ${floor.name}.`);
      }
      // Uppåt genom våningarna så länge våningen ovanför finns där skorstenen går
      const through: Floor[] = [];
      let last = floor;
      for (let a = floorAbove(house, last); a; a = floorAbove(house, last)) {
        if (!buildingFootprint(a).outer.some((p) => pointInPolygon(center, p))) break;
        through.push(a);
        last = a;
      }
      const lastBase = elev.get(last.id) ?? 0;
      const roofZ = roofZAt(rm, center, lastBase + floorHeight(last) - 300);
      let top: number;
      if (roofZ === null) {
        top = lastBase + floorToFloor(last) + ABOVE_ROOF;
        warnings.push(`Det finns inget tak ovanför skorstenen från ${name} på ${floor.name} – appen ritar den ${ABOVE_ROOF / 1000} m över bjälklaget.`);
      } else top = roofZ + ABOVE_ROOF;
      // Krockar med väggar på våningarna som skorstenen går igenom
      for (const a of through) {
        const hitWall = a.walls.find(
          (w) => w.kind !== 'oppen' && w.kind !== 'racke' && projectOnSegment(center, w.a, w.b).dist < w.thickness / 2 + ch.size / 2,
        );
        if (hitWall) warnings.push(`Skorstenen från ${name} på ${floor.name} går rakt igenom en vägg på ${a.name}. Flytta eldstaden eller väggen.`);
        else {
          const room = detectRooms(a).find((r) => pointInPolygon(center, r.inner));
          if (room) info.push(`Skorstenen går genom ${room.name.toLowerCase()} på ${a.name} – den kläs in med obrännbar skiva (eller visas som den är, om det är en stålskorsten).`);
        }
      }
      if (ch.kind === 'stal' && through.length === 0 && roofZ !== null) info.push(`Stålskorstenen går rakt upp från ${name} genom innertaket och taket.`);
      out.push({
        f,
        floor,
        kind: ch.kind,
        size: ch.size,
        center,
        ax,
        z0,
        top,
        roofZ,
        through,
        last,
        length: top - z0,
        warnings,
        info,
      });
    }
  }
  cache.set(house, out);
  return out;
}

/** Skorstenen till en viss eldstad */
export const chimneyOf = (house: House, furnitureId: string) => chimneys(house).find((c) => c.f.id === furnitureId) ?? null;

/** Skorstenar som går upp genom golvet på våningen (den står på en våning längre ner) */
export const chimneysThrough = (house: House, floor: Floor) => chimneys(house).filter((c) => c.through.some((a) => a.id === floor.id));

/** Hål i bjälklaget ovanför våningen (med brandavstånd runt skorstenen) */
export const chimneyHolesAbove = (house: House, floor: Floor) => {
  const above = floorAbove(house, floor);
  return above ? chimneysThrough(house, above).map((c) => chimneyOutline(c, FIRE_GAP)) : [];
};
