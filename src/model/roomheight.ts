// Hur högt det är till taket rakt ovanför en punkt i huset: bjälklaget, våningen ovanför där golvet är
// öppet (luftrum), eller innertaket under yttertaket.
import { ceilingAt } from './ceiling';
import { pointInPolygon } from './geometry';
import { floorAbove, floorElevations, floorHeight } from './levels';
import { roofModel } from './roof';
import { buildingFootprint, detectRooms } from './rooms';
import type { Floor, House, Point } from './types';

/** Ger en funktion som räknar ut takhöjden (mm över våningens golv) vid en punkt */
export function ceilingHeights(house: House): (floor: Floor, p: Point) => number {
  const elev = floorElevations(house);
  const roof = roofModel(house);
  const info = new Map<string, { outer: Point[][]; voids: Point[][] }>();
  const of = (f: Floor) => {
    let i = info.get(f.id);
    if (!i) {
      i = { outer: buildingFootprint(f).outer, voids: detectRooms(f).filter((r) => r.type === 'luftrum').map((r) => r.outline) };
      info.set(f.id, i);
    }
    return i;
  };
  return (floor, p) => {
    const base = elev.get(floor.id) ?? 0;
    let f = floor;
    for (;;) {
      const e = elev.get(f.id) ?? 0;
      const above = floorAbove(house, f);
      if (above && of(above).outer.some((u) => pointInPolygon(p, u))) {
        if (!of(above).voids.some((v) => pointInPolygon(p, v))) return e + floorHeight(f) - base;
        f = above;
        continue;
      }
      return ((roof && ceilingAt(roof, f, e, p)) ?? e + floorHeight(f)) - base;
    }
  };
}
