// Häll med inbyggd fläkt. Fläkten sitter mitt i hällen och suger matoset neråt. Antingen renas luften i
// ett kolfilter och går tillbaka ut i köket, eller så leds den ut genom en kanal under golvet till
// närmaste yttervägg. Kanalen räknas fram här och används av ventilationslagret och panelen.
import { add, dist, leftNormal, mul, normalize, pointInPolygon, projectOnSegment, sub } from '../model/geometry';
import { floorHeight, sortedFloors } from '../model/levels';
import { toPlan } from '../model/furniture';
import { wallDir } from '../model/ops';
import { buildingFootprint, detectRooms } from '../model/rooms';
import type { Floor, Furniture, House, Point } from '../model/types';
import { insideRoutes } from './electrical';

export const isHob = (f: Furniture) => f.type === 'hallflakt';
export const hobVent = (f: Furniture) => f.hobVent ?? 'kolfilter';

export interface HobDuct {
  /** Vägen under golvet, från hällen till strax innanför fasaden */
  route: Point[];
  /** Där kanalen kommer ut, 150 mm utanför fasaden */
  out: Point;
  /** Fasadens riktning vid gallret */
  along: Point;
  /** Kanalens längd ungefär (mm), utan den lodräta biten */
  length: number;
  bends: number;
}

/** Kanalens väg till närmaste fasad där ingen dörr eller lågt fönster är i vägen */
export function hobDuct(floor: Floor, f: Furniture): HobDuct | null {
  const outer = buildingFootprint(floor).outer;
  const from = toPlan(f, { x: 0, y: -f.d / 4 });
  const low = floor.openings.filter((o) => o.sill < 600);
  let best: { p: Point; along: Point; n: Point; d: number } | null = null;
  for (const poly of outer) {
    if (!pointInPolygon(from, poly)) continue;
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const len = dist(a, b);
      if (len < 800) return;
      const u = normalize(sub(b, a));
      let n = leftNormal(u);
      if (pointInPolygon(add(add(a, mul(u, len / 2)), mul(n, 50)), poly)) n = mul(n, -1);
      // Närmaste punkten på sidan, och därifrån utåt åt båda hållen tills väggen är fri
      const t0 = Math.min(len - 400, Math.max(400, (from.x - a.x) * u.x + (from.y - a.y) * u.y));
      for (let s = 0; s < len; s += 100) {
        const hit = [t0 + s, t0 - s].filter((t) => t >= 400 && t <= len - 400).find((t) => {
          const p = add(a, mul(u, t));
          return !low.some((o) => {
            const w = floor.walls.find((x) => x.id === o.wallId);
            if (!w || projectOnSegment(p, w.a, w.b).dist > w.thickness + 50) return false;
            const c = add(w.a, mul(wallDir(w), o.offset));
            return Math.abs((c.x - p.x) * u.x + (c.y - p.y) * u.y) < o.width / 2 + 250;
          });
        });
        if (hit === undefined) continue;
        const p = add(a, mul(u, hit));
        const d = Math.abs(p.x - from.x) + Math.abs(p.y - from.y);
        if (!best || d < best.d) best = { p, along: u, n, d };
        break;
      }
    });
  }
  if (!best) return null;
  const { p, along, n } = best as { p: Point; along: Point; n: Point };
  const inner = add(p, mul(n, -100));
  const route = insideRoutes(from, inner, outer)[0] ?? [from, inner];
  const length = route.reduce((s, q, i) => (i ? s + dist(q, route[i - 1]) : 0), 0) + 100;
  return { route, out: add(p, mul(n, 150)), along, length, bends: Math.max(0, route.length - 2) + 2 };
}

const FIRE = new Set(['braskamin', 'kakelugn', 'oppenspis']);
export const hasFireplace = (house: House) => house.floors.some((fl) => (fl.furniture ?? []).some((x) => FIRE.has(x.type)));

/** Köksfläktar som hänger ovanför hällen – de behövs inte när fläkten sitter i hällen */
export const hoodsAbove = (floor: Floor, f: Furniture) =>
  (floor.furniture ?? []).filter((m) => (m.type === 'koksflakt' || m.type === 'koksflakto') && dist(m.center, f.center) < 500);

/** Finns det en ugn i samma rum? (en vanlig spis eller ett högskåp med ugn) */
export function ovenNear(floor: Floor, f: Furniture): boolean {
  const room = detectRooms(floor).find((r) => pointInPolygon(f.center, r.outline));
  return (floor.furniture ?? []).some((x) => (x.type === 'ugnsskap' || x.type === 'spis') && (!room || pointInPolygon(x.center, room.outline)));
}

/** Ligger golvet på marken (platta) eller på ett bjälklag? */
export const onSlab = (house: House, floor: Floor) => sortedFloors(house)[0]?.id === floor.id && floorHeight(floor) > 0;
