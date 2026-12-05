// Var norr är: husets vridning mot väderstrecken. house.north = hur många grader medurs från
// "uppåt i planen" som norr ligger (0 = uppåt är norr).
import type { House, Point } from './types';

export const northDeg = (h: House) => (((h.north ?? 0) % 360) + 360) % 360;

/** Vrid en riktning i planen medurs (sett på skärmen, y nedåt) */
export function rotateCW(v: Point, deg: number): Point {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

const NAMES = ['norr', 'nordost', 'öster', 'sydost', 'söder', 'sydväst', 'väster', 'nordväst'];

/** Väderstreck (norr, nordost …) för en kompassriktning i grader */
export const compassName = (bearing: number) => NAMES[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];

/** Kompassriktning i grader (0 = norr, 90 = öster) för en riktning i planen */
export function planBearing(h: House, v: Point) {
  const phi = (Math.atan2(v.x, -v.y) * 180) / Math.PI;
  return (((phi - northDeg(h)) % 360) + 360) % 360;
}

/** Solens riktning i 3D (x, höjd, z = planens y), vriden efter var norr är. Solen står i sydost–syd. */
export function sunDir(h: House): [number, number, number] {
  const v = rotateCW({ x: 15, y: 10 }, northDeg(h));
  return [v.x, 25, v.y];
}
