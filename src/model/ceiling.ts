// Innertak och väggar upp till taket.
//
// Under taket får rummen ett vitt innertak:
// - platt (fackverk, inredningsbar vind, pulpet- och platta tak): i väggarnas överkant
// - lutande (saxtakstol): halva taklutningen, från väggarnas överkant upp mot mitten
// - snett (limträ- eller stålbalk, öppet till nock): följer taket hela vägen upp
// Där innertaket ligger högre än väggarna byggs väggarna upp till det (gavelspetsar inifrån,
// innerväggar upp till snedtaket).
import { halfPlane, pointInPolygon } from './geometry';
import { floorAbove, floorElevations, sortedFloors } from './levels';
import { buildingFootprint, detectRooms } from './rooms';
import { isBeamTruss, roofModel, type RoofModel, type RoofPoly, type Wing } from './roof';
import type { Floor, House, Point, Wall } from './types';
import { isOuterKind } from './types';
import { wallDir } from './ops';
import { outwardNormal } from './wallgeom';
import { shiftedWall } from './wallshift';

export type CeilingMode = 'plant' | 'halv' | 'snett' | 'vind';

/** Vilket innertak en flygel har */
export function ceilingMode(model: RoofModel, w: Wing): CeilingMode {
  const s = model.settings;
  // Vindsvåning: snedtak från knäväggarna upp till innerväggarnas höjd, sedan plant
  if (w.collar !== undefined && s.type !== 'platt') return 'vind';
  if (w.lean || s.type === 'pulpet' || s.type === 'platt') return 'plant';
  if (s.truss === 'sax') return 'halv';
  if (isBeamTruss(s.truss)) return 'snett';
  return 'plant';
}

/** Takets plan genom polygonens tre första hörn: höjden (mm) vid punkten p */
export function planeZ(poly: RoofPoly, p: Point): number | null {
  const [a, b, c] = poly.pts;
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
  const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  if (Math.abs(nz) < 1e-6) return null;
  return a.z - (nx * (p.x - a.x) + ny * (p.y - a.y)) / nz;
}

/** Innertakets höjd under takytan poly vid punkten p */
export function ceilingZ(model: RoofModel, poly: RoofPoly, p: Point): number | null {
  const w = poly.wing;
  if (!w) return null;
  const z = planeZ(poly, p);
  if (z === null) return null;
  const mode = ceilingMode(model, w);
  if (mode === 'plant') return w.eave;
  if (mode === 'halv') return w.eave + Math.max(0, z - w.eave) / 2;
  // Vindsvåningen: snedtaket 80 mm under takytan så att kanten mot det plana taket inte lyser igenom
  if (mode === 'vind') return Math.min(z - 80, w.collar ?? Infinity);
  // Snett innertak (synliga balkar): på bjälkarnas överkant, under råspont och läkt
  if (mode === 'snett') return z - 70;
  return z - 15;
}

/**
 * Innertaket under en takyta är plant i varje bit som returneras: på en vindsvåning delas ytan där
 * snedtaket når den plana delen (hanbjälkshöjden), annars är det en enda bit.
 */
export function ceilingPieces(model: RoofModel, poly: RoofPoly, region: Point[]): Point[][] {
  const w = poly.wing;
  if (!w || ceilingMode(model, w) !== 'vind' || w.collar === undefined) return [region];
  const zc = w.collar + 80;
  const o = region[0];
  const z0 = planeZ(poly, o);
  const zx = planeZ(poly, { x: o.x + 1000, y: o.y });
  const zy = planeZ(poly, { x: o.x, y: o.y + 1000 });
  if (z0 === null || zx === null || zy === null) return [region];
  const g = { x: (zx - z0) / 1000, y: (zy - z0) / 1000 };
  const gg = g.x * g.x + g.y * g.y;
  if (gg < 1e-9) return [region];
  // En punkt på linjen där taket når hanbjälkshöjden, och linjens riktning
  const k = (zc - z0) / gg;
  const p = { x: o.x + g.x * k, y: o.y + g.y * k };
  const q = { x: p.x - g.y, y: p.y + g.x };
  return [halfPlane(region, p, q, 1), halfPlane(region, p, q, -1)].filter((x) => x.length >= 3);
}

/** Gäller takytan för våningen f vid punkten p? (taket sitter på våningen, eller är förlängt ut över den) */
export function roofCovers(poly: RoofPoly, f: Floor, elev: number, p: Point): boolean {
  const w = poly.wing;
  if (!w || poly.kind !== 'roof') return false;
  if (!pointInPolygon(p, poly.pts)) return false;
  if (Math.abs(w.base - elev) < 1) return true;
  return (w.extended ?? []).some((e) => e.floorId === f.id && p.x >= e.rect.minX && p.x <= e.rect.maxX && p.y >= e.rect.minY && p.y <= e.rect.maxY);
}

/** Innertakets höjd för våningen f vid punkten p (lägsta takytan som täcker punkten), null om inget tak där */
export function ceilingAt(model: RoofModel, f: Floor, elev: number, p: Point): number | null {
  let best: number | null = null;
  let bestRoof = Infinity;
  for (const poly of model.polys) {
    if (!roofCovers(poly, f, elev, p)) continue;
    const rz = planeZ(poly, p);
    if (rz === null || rz >= bestRoof) continue;
    bestRoof = rz;
    best = ceilingZ(model, poly, p);
  }
  return best;
}

/** En vägg som byggs upp ovanför sin överkant, upp till innertaket */
export interface WallInfill {
  floorId: string;
  wall: Wall;
  /** Väggens start och riktning (sidoförskjuten som i 3D) */
  a: Point;
  dir: Point;
  /** Ytterväggar byggs bara upp på insidan (utsidan är gavelns fasad); inward = normal in mot rummet */
  inward: Point | null;
  /** Väggens överkant (mm, absolut höjd) */
  bottom: number;
  /** Höjdprofil längs väggen: s = avstånd från a, z = överkant (absolut) */
  profile: { s: number; z: number }[];
}

/** Alla väggar som ska byggas upp till innertaket */
export function wallInfills(house: House, model: RoofModel | null = roofModel(house)): WallInfill[] {
  if (!model) return [];
  const elevs = floorElevations(house);
  const out: WallInfill[] = [];
  for (const f of sortedFloors(house)) {
    const elev = elevs.get(f.id) ?? 0;
    const above = floorAbove(house, f);
    const upper = above ? buildingFootprint(above).outer : [];
    let rooms: ReturnType<typeof detectRooms> | null = null;
    for (const w0 of f.walls) {
      if (w0.kind === 'oppen' || w0.kind === 'racke') continue;
      const w = shiftedWall(f, w0);
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      if (L < 100) continue;
      const d = wallDir(w);
      let inward: Point | null = null;
      if (isOuterKind(w0.kind)) {
        rooms ??= detectRooms(f);
        const n = outwardNormal(w0, rooms);
        if (!n) continue;
        inward = { x: -n.x, y: -n.y };
      }
      // Innertaket mäts där det möter väggen: på insidan för ytterväggar, i mitten för innerväggar
      const off = inward ? w.thickness / 2 : 0;
      const n = Math.max(2, Math.ceil(L / 200));
      const bottom = elev + w.height;
      const profile: { s: number; z: number }[] = [];
      let any = false;
      for (let i = 0; i <= n; i++) {
        const s = (i / n) * L;
        const p = { x: w.a.x + d.x * s + (inward?.x ?? 0) * off, y: w.a.y + d.y * s + (inward?.y ?? 0) * off };
        // Där väggen ligger under våningen ovanför går den redan upp till bjälklaget
        // (en vägg kan ligga delvis under övervåningen och delvis under ett högre tak)
        const mid = { x: w.a.x + d.x * s, y: w.a.y + d.y * s };
        const c = upper.some((u) => pointInPolygon(mid, u)) ? null : ceilingAt(model, f, elev, p);
        // Lite högre än innertaket, så att inget glapp syns där de möts
        const z = c === null ? bottom : Math.max(bottom, c + 40);
        if (z > bottom + 60) any = true;
        profile.push({ s, z });
      }
      if (any) out.push({ floorId: f.id, wall: w0, a: w.a, dir: d, inward, bottom, profile });
    }
  }
  return out;
}
