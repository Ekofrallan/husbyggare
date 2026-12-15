// Marken på fasad- och sektionsritningar: den nya marken (heldragen) och den befintliga (streckad) när
// tomten lutar, och höjder i meter över havet om entréplanets golvhöjd är känd.
import { add, mul } from '../model/geometry';
import { terrain } from '../model/terrain';
import type { House, Point } from '../model/types';

/** Höjd som text: över havet (+45,30) om golvhöjden är känd, annars mot entréplanets golv (±0,00) */
export function levelLabel(house: House, mm: number): string {
  const ffh = house.slope?.ffh;
  if (ffh !== undefined) return `+${(ffh + mm / 1000).toFixed(2).replace('.', ',')}`;
  if (Math.abs(mm) < 1) return '±0,00';
  return `${mm < 0 ? '−' : '+'}${(Math.abs(mm) / 1000).toFixed(2).replace('.', ',')}`;
}

export interface GroundProfile {
  /** Ny mark, ritningens koordinater (x längs ritningen, y = −höjd) */
  line: Point[];
  /** Befintlig mark, eller null om den är densamma */
  natural: Point[] | null;
  /** Där texten "befintlig mark" får plats: där linjerna skiljer sig mest, och om den befintliga ligger under */
  label: { p: Point; below: boolean } | null;
}

/**
 * Markens höjd längs en linje i planen: punkten origin + right · x för x från x0 till x1.
 * Null om marken är plan.
 */
export function groundProfile(house: House, origin: Point, right: Point, x0: number, x1: number, avoid: [number, number][] = []): GroundProfile | null {
  const T = terrain(house);
  if (!T) return null;
  const n = Math.max(2, Math.ceil((x1 - x0) / 100));
  const line: Point[] = [];
  const nat: Point[] = [];
  let differs = false;
  let best: { p: Point; below: boolean } | null = null;
  let bestD = 0;
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const p = add(origin, mul(right, x));
    const z = T.at(p);
    const zn = T.natural(p);
    if (Math.abs(z - zn) > 20) differs = true;
    if (Math.abs(z - zn) > bestD && !avoid.some(([a, b]) => x > a - 1500 && x < b + 1500)) {
      bestD = Math.abs(z - zn);
      best = { p: { x, y: -zn }, below: zn < z };
    }
    line.push({ x, y: -z });
    nat.push({ x, y: -zn });
  }
  return { line: simplify(line), natural: differs ? simplify(nat) : null, label: differs ? best : null };
}

/** Ta bort punkter som ligger på en rak linje mellan grannarna */
function simplify(pts: Point[]): Point[] {
  const out: Point[] = [pts[0]];
  for (let i = 1; i + 1 < pts.length; i++) {
    const a = out[out.length - 1];
    const b = pts[i];
    const c = pts[i + 1];
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (Math.abs(cross) / Math.max(1, Math.hypot(c.x - a.x, c.y - a.y)) > 2) out.push(b);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Delarna av en linje som ligger utanför intervallen (längs x) – för marken utanför ett uppskuret hus */
export function clipOutside(pts: Point[], ivs: [number, number][]): Point[][] {
  const inside = (x: number) => ivs.some(([a, b]) => x > a + 0.5 && x < b - 0.5);
  const cuts = ivs.flat();
  const dense: Point[] = [];
  for (let i = 0; i < pts.length; i++) {
    dense.push(pts[i]);
    const a = pts[i];
    const b = pts[i + 1];
    if (!b) break;
    for (const c of cuts.filter((c) => c > Math.min(a.x, b.x) && c < Math.max(a.x, b.x)).sort((p, q) => (a.x < b.x ? p - q : q - p)))
      dense.push({ x: c, y: a.y + ((b.y - a.y) * (c - a.x)) / (b.x - a.x) });
  }
  const out: Point[][] = [];
  let cur: Point[] = [];
  for (let i = 0; i < dense.length; i++) {
    const p = dense[i];
    const next = dense[i + 1];
    cur.push(p);
    if (next && inside((p.x + next.x) / 2)) {
      if (cur.length > 1) out.push(cur);
      cur = [];
    }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}
