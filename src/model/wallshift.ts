// Förskjutning av innerväggar i sidled: en innervägg som fortsätter rakt ut från ett hörn i en
// yttervägg läggs så att väggarnas insidor går i liv på den sida där väggen är "fri" – annars blir
// det ett hack på ca 10 cm där den tunnare innerväggen tar vid.
import { add, cross, leftNormal, mul, pointKey } from './geometry';
import { wallDir, wallLength } from './ops';
import type { Floor, Point, Wall } from './types';
import { isOuterKind } from './types';

const cache = new WeakMap<Floor, Map<string, number>>();

/**
 * Hur långt varje väggs kropp ligger förskjuten åt vänster (sett från a mot b) från centrumlinjen, mm.
 * Bara väggar med förskjutning finns med.
 */
export function wallShifts(floor: Floor): Map<string, number> {
  const hit = cache.get(floor);
  if (hit) return hit;
  const at = new Map<string, { w: Wall; d: Point }[]>();
  const push = (p: Point, w: Wall, d: Point) => {
    const k = pointKey(p);
    if (!at.has(k)) at.set(k, []);
    at.get(k)!.push({ w, d });
  };
  for (const w of floor.walls) {
    if (wallLength(w) < 1) continue;
    const u = wallDir(w);
    push(w.a, w, u);
    push(w.b, w, mul(u, -1));
  }
  const out = new Map<string, number>();
  for (const w of floor.walls) {
    if (w.kind !== 'innervagg' || wallLength(w) < 1) continue;
    const u = wallDir(w);
    for (const [p, d] of [
      [w.a, u],
      [w.b, mul(u, -1)],
    ] as [Point, Point][]) {
      const ends = at.get(pointKey(p)) ?? [];
      // En tjockare yttervägg som fortsätter rakt på andra sidan noden
      const E = ends.find((e) => e.w !== w && isOuterKind(e.w.kind) && e.w.thickness > w.thickness && Math.abs(cross(e.d, d)) < 1e-6 && e.d.x * d.x + e.d.y * d.y < 0);
      if (!E) continue;
      // Övriga väggar i noden – ligger de alla på samma sida är den andra sidan "fri"
      const sides = ends.filter((e) => e.w !== w && e !== E).map((e) => Math.sign(cross(d, e.d)));
      if (!sides.length || !sides.every((s) => s === sides[0]) || sides[0] === 0) continue;
      const freeRel = -sides[0]; // +1 = vänster om d
      // Uttryckt i väggens egen riktning (a → b): d = u vid a, d = -u vid b
      const free = d === u ? freeRel : -freeRel;
      out.set(w.id, (free * (E.w.thickness - w.thickness)) / 2);
      break;
    }
  }
  cache.set(floor, out);
  return out;
}

export const wallShift = (floor: Floor, w: Wall) => wallShifts(floor).get(w.id) ?? 0;

/** Väggens kropp: halva tjockleken åt vänster resp. höger om centrumlinjen (sett från a mot b) */
export function wallHalves(floor: Floor, w: Wall): { left: number; right: number } {
  const s = wallShift(floor, w);
  return { left: w.thickness / 2 + s, right: w.thickness / 2 - s };
}

/** Väggen flyttad i sidled så att dess centrumlinje går mitt i kroppen (för att rita öppningar) */
export function shiftedWall(floor: Floor, w: Wall): Wall {
  const s = wallShift(floor, w);
  if (!s) return w;
  const n = mul(leftNormal(wallDir(w)), s);
  return { ...w, a: add(w.a, n), b: add(w.b, n) };
}
