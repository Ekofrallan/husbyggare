import { GRID } from '../model/defaults';
import { add, dist, dot, len, mul, projectOnSegment, roundPoint, segmentIntersection, sub } from '../model/geometry';
import type { Floor, Point } from '../model/types';

export type SnapKind = 'endpoint' | 'wall' | 'angle' | 'align' | 'grid' | 'ghost';

export interface SnapResult {
  p: Point;
  kind: SnapKind;
  guides: { a: Point; b: Point }[];
}

/** Snäppsteg som passar zoomnivån */
export function snapStep(scale: number) {
  if (10 * scale >= 6) return 10;
  if (50 * scale >= 6) return 50;
  return GRID;
}

/**
 * Hitta bästa punkten nära markören.
 * Prioritet: väggände → (vinkel från ankare, ev. mot vägg eller linjerat) → på vägg → rutnät.
 */
export function snap(
  raw: Point,
  floor: Floor,
  scale: number,
  /** ghost = våningen under (eller ovanför): snäpper också, men med lägre prioritet */
  opts: { anchor?: Point | null; exclude?: Point | null; ghost?: Floor | null } = {},
): SnapResult {
  const tol = 10 / scale;
  const step = snapStep(scale);
  const ex = opts.exclude ?? null;
  const isEx = (p: Point) => !!ex && dist(p, ex) < 1;
  const walls = floor.walls.filter((w) => !isEx(w.a) && !isEx(w.b));
  const endpoints = walls.flatMap((w) => [w.a, w.b]);
  const gWalls = opts.ghost?.walls ?? [];
  const gEnds = gWalls.flatMap((w) => [w.a, w.b]);

  // 1. Väggände
  let best: Point | null = null;
  let bd = tol;
  for (const p of endpoints) {
    const d = dist(raw, p);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  if (best) return { p: best, kind: 'endpoint', guides: [] };
  // 1b. Hörn på våningen under
  for (const p of gEnds) {
    const d = dist(raw, p);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  if (best) return { p: best, kind: 'ghost', guides: [] };

  // 2. Vinkellås från ankarpunkten (0°, 45°, 90° …)
  const anchor = opts.anchor;
  if (anchor) {
    const v = sub(raw, anchor);
    if (len(v) > 1) {
      const ang = Math.atan2(v.y, v.x);
      const stepA = Math.PI / 4;
      const snapped = Math.round(ang / stepA) * stepA;
      if (Math.abs(ang - snapped) < (7 * Math.PI) / 180) {
        const k = Math.round(snapped / stepA);
        const dirs: Point[] = [
          { x: 1, y: 0 },
          { x: Math.SQRT1_2, y: Math.SQRT1_2 },
          { x: 0, y: 1 },
          { x: -Math.SQRT1_2, y: Math.SQRT1_2 },
          { x: -1, y: 0 },
          { x: -Math.SQRT1_2, y: -Math.SQRT1_2 },
          { x: 0, y: -1 },
          { x: Math.SQRT1_2, y: -Math.SQRT1_2 },
        ];
        const d = dirs[((k % 8) + 8) % 8];
        const along = dot(v, d);
        const onRay = add(anchor, mul(d, along));

        // Mot en befintlig vägg längs strålen?
        let hit: Point | null = null;
        let hd = tol;
        for (const w of walls) {
          const x = segmentIntersection(anchor, add(anchor, d), w.a, w.b);
          if (x && x.u >= 0 && x.u <= 1 && x.t > 1 && Math.abs(x.t - along) < hd) {
            hd = Math.abs(x.t - along);
            hit = x.point;
          }
        }
        if (hit) return { p: roundPoint(hit), kind: 'wall', guides: [] };
        for (const w of gWalls) {
          const x = segmentIntersection(anchor, add(anchor, d), w.a, w.b);
          if (x && x.u >= 0 && x.u <= 1 && x.t > 1 && Math.abs(x.t - along) < hd) {
            hd = Math.abs(x.t - along);
            hit = x.point;
          }
        }
        if (hit) return { p: roundPoint(hit), kind: 'ghost', guides: [] };

        // Linjera mot andra hörn (bara för raka vinklar)
        const guides: SnapResult['guides'] = [];
        let p = add(anchor, mul(d, Math.round(along / step) * step));
        if (d.y === 0) {
          const q = [...endpoints, ...gEnds].find((e) => Math.abs(e.x - onRay.x) < tol && !(e.x === anchor.x && e.y === anchor.y));
          if (q) {
            p = { x: q.x, y: anchor.y };
            guides.push({ a: q, b: p });
          }
        } else if (d.x === 0) {
          const q = [...endpoints, ...gEnds].find((e) => Math.abs(e.y - onRay.y) < tol && !(e.x === anchor.x && e.y === anchor.y));
          if (q) {
            p = { x: anchor.x, y: q.y };
            guides.push({ a: q, b: p });
          }
        }
        return { p: roundPoint(p), kind: guides.length ? 'align' : 'angle', guides };
      }
    }
  }

  // 3. På en vägg
  let wallHit: Point | null = null;
  let wd = tol;
  for (const w of walls) {
    const pr = projectOnSegment(raw, w.a, w.b);
    if (pr.dist < wd && pr.t > 0 && pr.t < 1) {
      wd = pr.dist;
      wallHit = pr.point;
    }
  }
  if (wallHit) return { p: roundPoint(wallHit), kind: 'wall', guides: [] };
  // 3b. På en vägg på våningen under
  for (const w of gWalls) {
    const pr = projectOnSegment(raw, w.a, w.b);
    if (pr.dist < wd && pr.t > 0 && pr.t < 1) {
      wd = pr.dist;
      wallHit = pr.point;
    }
  }
  if (wallHit) return { p: roundPoint(wallHit), kind: 'ghost', guides: [] };

  // 4. Rutnät, linjerat mot hörn om något ligger nära i x eller y
  const p = { x: Math.round(raw.x / step) * step, y: Math.round(raw.y / step) * step };
  const guides: SnapResult['guides'] = [];
  const qx = [...endpoints, ...gEnds].find((e) => Math.abs(e.x - raw.x) < tol);
  if (qx) p.x = qx.x;
  const qy = [...endpoints, ...gEnds].find((e) => Math.abs(e.y - raw.y) < tol);
  if (qy) p.y = qy.y;
  if (qx) guides.push({ a: qx, b: p });
  if (qy) guides.push({ a: qy, b: p });
  return { p, kind: guides.length ? 'align' : 'grid', guides };
}
