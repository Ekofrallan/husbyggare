// Väggarnas verkliga konturer (båda sidor), med hörn som möts snyggt i L-, T- och X-anslutningar.
import { add, cross, dist, leftNormal, lineIntersection, mul, pointInPolygon, pointKey, sub } from './geometry';
import { wallDir, wallLength } from './ops';
import type { Room } from './rooms';
import type { Floor, Point, Wall } from './types';
import { isOuterKind } from './types';
import { wallHalves } from './wallshift';

interface End {
  w: Wall;
  atA: boolean;
  /** Riktning från noden in i väggen */
  d: Point;
  /** Halva tjockleken åt vänster resp. höger om d (väggen kan vara förskjuten i sidled) */
  hl: number;
  hr: number;
  left?: Point;
  right?: Point;
}

/**
 * Polygon per vägg: [A_höger, B_höger, B, B_vänster, A_vänster, A]
 * (höger/vänster sett längs väggen från a till b). Index 0–1 = högersidan, 3–4 = vänstersidan.
 */
export function wallPolygons(floor: Floor): Map<string, Point[]> {
  const nodes = new Map<string, { p: Point; ends: End[] }>();
  const addEnd = (p: Point, e: End) => {
    const k = pointKey(p);
    if (!nodes.has(k)) nodes.set(k, { p, ends: [] });
    nodes.get(k)!.ends.push(e);
  };
  for (const w of floor.walls) {
    if (wallLength(w) < 1) continue;
    const u = wallDir(w);
    const hv = wallHalves(floor, w);
    addEnd(w.a, { w, atA: true, d: u, hl: hv.left, hr: hv.right });
    addEnd(w.b, { w, atA: false, d: mul(u, -1), hl: hv.right, hr: hv.left });
  }

  for (const { p: N, ends } of nodes.values()) {
    ends.sort((x, y) => Math.atan2(x.d.y, x.d.x) - Math.atan2(y.d.y, y.d.x));
    const n = ends.length;
    // En vägg "går förbi" anslutande väggar av lägre rang (ytter före inner, tjock före tunn),
    // så att t.ex. en innervägg inte skär hack i en yttervägg.
    const rank = (e: End) => (e.w.kind === 'yttervagg' ? 2e6 : isOuterKind(e.w.kind) ? 1e6 : 0) + e.w.thickness;
    const corner = (e: End, f: End) => {
      const pe = add(N, mul(leftNormal(e.d), e.hl));
      const pf = add(N, mul(leftNormal(f.d), -f.hr));
      let x = e !== f && Math.abs(cross(e.d, f.d)) > 1e-6 ? lineIntersection(pe, e.d, pf, f.d) : null;
      if (x && dist(x, N) > 4 * Math.max(e.hl, e.hr, f.hl, f.hr)) x = null; // mycket spetsig vinkel
      return { pe, pf, x };
    };
    for (let i = 0; i < n; i++) {
      const e = ends[i];
      // Vänster sida: närmaste vägg moturs med minst samma rang
      let j = 1;
      while (j < n && rank(ends[(i + j) % n]) < rank(e)) j++;
      const f = ends[(i + j) % n];
      const c = corner(e, f);
      e.left = c.x ?? c.pe;
      // Höger sida: närmaste vägg medurs med minst samma rang
      let k = 1;
      while (k < n && rank(ends[(i - k + n) % n]) < rank(e)) k++;
      const g = ends[(i - k + n) % n];
      const c2 = corner(g, e);
      e.right = c2.x ?? c2.pf;
    }
  }

  const endOf = (w: Wall, atA: boolean) => nodes.get(pointKey(atA ? w.a : w.b))!.ends.find((e) => e.w === w && e.atA === atA)!;
  const out = new Map<string, Point[]>();
  for (const w of floor.walls) {
    if (wallLength(w) < 1) continue;
    const A = endOf(w, true);
    const B = endOf(w, false);
    out.set(w.id, [A.right!, B.left!, w.b, B.right!, A.left!, w.a]);
  }
  return out;
}

/** Utåtriktad normal för en yttervägg (pekar ut från huset), eller null om båda sidor är ute/inne */
export function outwardNormal(w: Wall, rooms: Room[]): Point | null {
  const u = wallDir(w);
  const n = leftNormal(u);
  const mid = mul(add(w.a, w.b), 0.5);
  const off = w.thickness / 2 + 100;
  const inside = (p: Point) => rooms.some((r) => pointInPolygon(p, r.outline));
  const inL = inside(add(mid, mul(n, off)));
  const inR = inside(sub(mid, mul(n, off)));
  if (inL && !inR) return mul(n, -1);
  if (inR && !inL) return n;
  return null;
}

/** Ytterkantens två hörn för en vägg givet vilken sida som är ute */
export function outerFace(poly: Point[], w: Wall, outward: Point): [Point, Point] {
  const n = leftNormal(wallDir(w));
  const leftIsOut = outward.x * n.x + outward.y * n.y > 0;
  return leftIsOut ? [poly[4], poly[3]] : [poly[0], poly[1]];
}
