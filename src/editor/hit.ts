import { OPENING_PRESETS } from '../model/defaults';
import { add, cross, dist, dot, leftNormal, mul, projectOnSegment, sub } from '../model/geometry';
import { openingsOverlap, wallDir, wallLength } from '../model/ops';
import type { Floor, Opening, OpeningKind, Point, Wall } from '../model/types';

export function hitNode(floor: Floor, p: Point, tol: number): Point | null {
  let best: Point | null = null;
  let bd = tol;
  for (const w of floor.walls)
    for (const q of [w.a, w.b]) {
      const d = dist(p, q);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
  return best;
}

export function hitOpening(floor: Floor, p: Point, tol: number): Opening | null {
  for (const o of floor.openings) {
    const w = floor.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const u = wallDir(w);
    const n = leftNormal(u);
    const rel = sub(p, w.a);
    const along = dot(rel, u) - o.offset;
    const across = dot(rel, n);
    if (Math.abs(along) <= o.width / 2 && Math.abs(across) <= w.thickness / 2 + tol) return o;
  }
  return null;
}

export function hitWall(floor: Floor, p: Point, tol: number): Wall | null {
  let best: Wall | null = null;
  let bd = Infinity;
  for (const w of floor.walls) {
    const pr = projectOnSegment(p, w.a, w.b);
    if (pr.dist <= w.thickness / 2 + tol && pr.dist < bd) {
      bd = pr.dist;
      best = w;
    }
  }
  return best;
}

export interface OpeningPlacement {
  wall: Wall;
  offset: number;
  width: number;
  valid: boolean;
  swing: 1 | -1;
  hingeAtStart: boolean;
  /** Punkten där öppningen snäppt mot en granne (för markering) */
  joint: Point | null;
}

/**
 * Snäpp en öppning kant-i-kant mot andra öppningar på samma vägg.
 * Returnerar justerad offset och var skarven hamnar (avstånd från väggens start).
 */
export function snapOpeningOffset(
  floor: Floor,
  wall: Wall,
  offset: number,
  width: number,
  scale: number,
  ignoreId?: string,
): { offset: number; jointAt: number | null } {
  const tol = 12 / scale;
  const L = wallLength(wall);
  let best: { offset: number; jointAt: number } | null = null;
  let bd = tol;
  for (const o of floor.openings) {
    if (o.wallId !== wall.id || o.id === ignoreId) continue;
    for (const side of [-1, 1]) {
      const cand = o.offset + side * (o.width + width) / 2;
      if (cand < width / 2 || cand > L - width / 2) continue;
      const d = Math.abs(cand - offset);
      if (d < bd) {
        bd = d;
        best = { offset: cand, jointAt: o.offset + (side * o.width) / 2 };
      }
    }
  }
  return best ?? { offset, jointAt: null };
}

/** Var en ny dörr/ett nytt fönster skulle hamna om man klickar här */
export function openingPlacement(
  floor: Floor,
  p: Point,
  kind: OpeningKind,
  scale: number,
  width = OPENING_PRESETS[kind].width,
  ignoreId?: string,
): OpeningPlacement | null {
  const tol = 15 / scale;
  let best: { wall: Wall; d: number; t: number } | null = null;
  for (const w of floor.walls) {
    if (w.kind === 'racke' || w.kind === 'oppen') continue;
    const pr = projectOnSegment(p, w.a, w.b);
    if (pr.dist < w.thickness / 2 + tol && (!best || pr.dist < best.d)) best = { wall: w, d: pr.dist, t: pr.tc };
  }
  if (!best) return null;
  const L = wallLength(best.wall);
  const u = wallDir(best.wall);
  const side = cross(u, sub(p, best.wall.a)) >= 0 ? 1 : -1;
  let offset = Math.round((best.t * L) / 10) * 10;
  offset = Math.max(width / 2, Math.min(L - width / 2, offset));
  const sn = snapOpeningOffset(floor, best.wall, offset, width, scale, ignoreId);
  offset = sn.offset;
  const along = best.t * L;
  const valid = L >= width + 20 && !openingsOverlap(floor, best.wall.id, offset, width, ignoreId);
  return {
    wall: best.wall,
    offset,
    width,
    valid,
    swing: side as 1 | -1,
    // Gångjärnet hamnar på den sida av öppningen som ligger närmast väggens start om markören är där
    hingeAtStart: along < offset,
    joint: sn.jointAt === null ? null : add(best.wall.a, mul(u, sn.jointAt)),
  };
}
